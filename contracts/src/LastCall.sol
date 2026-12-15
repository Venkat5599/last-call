// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IERC20Minimal {
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/// @title LastCall
/// @notice Parimutuel yes/no markets on Centaur theses, paid in a test token.
///
/// Flow: the opener opens a market, the agent posts an estimate, anyone stakes until
/// `closesAt`. After close the proposer posts an outcome with the hash of the answer it
/// read. For `CHALLENGE_WINDOW` seconds anyone can challenge by posting `CHALLENGE_BOND`.
/// If nobody challenges, the outcome stands and winners claim.
///
/// Payout: a winner gets their stake back plus a pro rata share of
/// (losing pool - fee). The fee is `FEE_BPS` of the losing pool and goes to `feePool`,
/// which pays challenger rewards. Shares are rounded down; the last winner to claim gets
/// the remainder, so no tokens are left behind once every winner has claimed.
/// If the winning pool is 0, or the outcome is Invalid, every staker gets their stake back.
///
/// Trust: the proposer both proposes and resolves challenges. A challenge forces a fresh
/// public read but does not remove that trust.
///
/// Liveness: if the proposer goes silent, funds do not stay locked. A market with no
/// proposal `RESOLVE_TIMEOUT` after `closesAt`, or a challenge still unanswered
/// `RESOLVE_TIMEOUT` after `challengeEndsAt`, can be expired by anyone (`expire`, or
/// lazily by `refund`). It then refunds every staker; a challenger gets the bond back.
contract LastCall {
    // ---------------------------------------------------------------- types

    enum Kind {
        Backers,
        Reason
    }

    enum Outcome {
        None,
        Yes,
        No,
        Invalid
    }

    enum Status {
        Open,
        Proposed,
        Challenged,
        Settled,
        Refunding
    }

    struct Market {
        uint64 thesisId;
        Kind kind;
        uint32 openingHolders; // Backers: N. Reason: 0.
        uint32 threshold; // Backers: K. Reason: 0.
        uint64 closesAt; // unix seconds
        uint16 estimateBps; // 0..10000, agent's estimate of YES
        uint256 yesPool;
        uint256 noPool;
        Status status;
        Outcome proposed;
        bytes32 answerHash;
        uint64 challengeEndsAt;
        address challenger;
    }

    struct Stake {
        uint256 yes;
        uint256 no;
    }

    /// @dev Per-market payout bookkeeping, set at settlement.
    struct Payout {
        uint256 distributable; // losing pool minus fee
        uint256 paidStake; // winning stake already claimed
        uint256 paidShare; // share of `distributable` already paid
    }

    // ------------------------------------------------------------ constants

    uint256 public constant MAX_STAKE_PER_WALLET = 100e18;
    uint256 public constant MAX_POOL = 5_000e18;
    uint256 public constant CHALLENGE_BOND = 10e18;
    uint256 public constant FEE_BPS = 200;
    /// @notice How long the proposer has to propose (after `closesAt`) or to answer a
    /// challenge (after `challengeEndsAt`) before anyone can expire the market to refunds.
    uint256 public constant RESOLVE_TIMEOUT = 7 days;
    /// @notice Upper bound on the constructor's challenge window.
    uint64 public constant MAX_CHALLENGE_WINDOW = 30 days;
    uint256 internal constant BPS = 10_000;

    // ---------------------------------------------------------------- state

    IERC20Minimal public immutable token;
    address public immutable opener;
    address public immutable agent;
    address public immutable proposer;
    address public immutable owner;
    uint64 public immutable CHALLENGE_WINDOW;

    bool public paused;
    /// @notice Fees and forfeited bonds. Pays challenger rewards.
    uint256 public feePool;

    Market[] internal _markets;
    mapping(uint256 => mapping(address => Stake)) internal _stakes;
    mapping(uint256 => mapping(address => bool)) public claimed;
    mapping(uint256 => Payout) public payouts;

    uint256 private _lock = 1;

    // --------------------------------------------------------------- events

    event MarketOpened(
        uint256 indexed id, uint64 indexed thesisId, Kind kind, uint32 openingHolders, uint32 threshold, uint64 closesAt
    );
    event EstimatePosted(uint256 indexed id, uint16 bps, bytes32 reasonsHash);
    event Staked(uint256 indexed id, address indexed who, bool yes, uint256 amount);
    event Proposed(uint256 indexed id, Outcome outcome, bytes32 answerHash, string answerUri, uint64 challengeEndsAt);
    event Challenged(uint256 indexed id, address indexed challenger);
    event ChallengeResolved(uint256 indexed id, bool confirmed);
    event Settled(uint256 indexed id, Outcome outcome);
    event Claimed(uint256 indexed id, address indexed who, uint256 amount);
    event Refunded(uint256 indexed id, address indexed who, uint256 amount);
    event Expired(uint256 indexed id);
    event Paused();
    event Unpaused();

    // --------------------------------------------------------------- errors

    error NotOpener();
    error NotAgent();
    error NotProposer();
    error NotOwner();
    error ZeroAddress();
    error ZeroWindow();
    error IsPaused();
    error NotPaused();
    error Reentrancy();
    error UnknownMarket();
    error BadParams();
    error BadBps();
    error NotOpen();
    error MarketClosed();
    error NotClosed();
    error ZeroAmount();
    error WalletCapExceeded();
    error PoolCapExceeded();
    error BadOutcome();
    error NotProposed();
    error WindowClosed();
    error WindowOpen();
    error NotChallenged();
    error NotClaimable();
    error NotRefundable();
    error AlreadyClaimed();
    error NothingToClaim();
    error NothingToRefund();
    error TransferFailed();
    error TooLate();
    error NotExpirable();

    // ------------------------------------------------------------ modifiers

    modifier onlyOpener() {
        if (msg.sender != opener) revert NotOpener();
        _;
    }

    modifier onlyAgent() {
        if (msg.sender != agent) revert NotAgent();
        _;
    }

    modifier onlyProposer() {
        if (msg.sender != proposer) revert NotProposer();
        _;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert IsPaused();
        _;
    }

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    modifier exists(uint256 id) {
        if (id >= _markets.length) revert UnknownMarket();
        _;
    }

    constructor(
        address token_,
        address opener_,
        address agent_,
        address proposer_,
        address owner_,
        uint64 challengeWindow_
    ) {
        if (
            token_ == address(0) || opener_ == address(0) || agent_ == address(0) || proposer_ == address(0)
                || owner_ == address(0)
        ) revert ZeroAddress();
        if (challengeWindow_ == 0 || challengeWindow_ > MAX_CHALLENGE_WINDOW) revert ZeroWindow();
        token = IERC20Minimal(token_);
        opener = opener_;
        agent = agent_;
        proposer = proposer_;
        owner = owner_;
        CHALLENGE_WINDOW = challengeWindow_;
    }

    // ---------------------------------------------------------------- roles

    /// @notice Open a market. Ids start at 0.
    /// Backers: 0 < threshold <= openingHolders. Reason: both 0.
    function openMarket(uint64 thesisId, Kind kind, uint32 openingHolders, uint32 threshold, uint64 closesAt)
        external
        onlyOpener
        whenNotPaused
        returns (uint256 marketId)
    {
        if (closesAt <= block.timestamp) revert BadParams();
        if (kind == Kind.Backers) {
            if (threshold == 0 || threshold > openingHolders) revert BadParams();
        } else if (openingHolders != 0 || threshold != 0) {
            revert BadParams();
        }

        marketId = _markets.length;
        Market storage m = _markets.push();
        m.thesisId = thesisId;
        m.kind = kind;
        m.openingHolders = openingHolders;
        m.threshold = threshold;
        m.closesAt = closesAt;
        emit MarketOpened(marketId, thesisId, kind, openingHolders, threshold, closesAt);
    }

    /// @notice Post or update the agent's estimate of YES, in basis points.
    function postEstimate(uint256 marketId, uint16 bps, bytes32 reasonsHash) external onlyAgent exists(marketId) {
        Market storage m = _markets[marketId];
        if (m.status != Status.Open) revert NotOpen();
        if (block.timestamp >= m.closesAt) revert MarketClosed();
        if (bps > BPS) revert BadBps();
        m.estimateBps = bps;
        emit EstimatePosted(marketId, bps, reasonsHash);
    }

    /// @notice Propose the outcome once the market has closed. One proposal per market.
    function propose(uint256 marketId, Outcome outcome, bytes32 answerHash, string calldata answerUri)
        external
        onlyProposer
        whenNotPaused
        exists(marketId)
    {
        Market storage m = _markets[marketId];
        if (m.status != Status.Open) revert NotOpen();
        if (block.timestamp < m.closesAt) revert NotClosed();
        if (block.timestamp >= uint256(m.closesAt) + RESOLVE_TIMEOUT) revert TooLate();
        if (outcome == Outcome.None) revert BadOutcome();

        uint64 endsAt = uint64(block.timestamp) + CHALLENGE_WINDOW;
        m.status = Status.Proposed;
        m.proposed = outcome;
        m.answerHash = answerHash;
        m.challengeEndsAt = endsAt;
        emit Proposed(marketId, outcome, answerHash, answerUri, endsAt);
    }

    /// @notice Answer a challenge after a fresh read.
    /// confirmed = true: the proposal stands, the bond goes to the fee pool, the market settles.
    /// confirmed = false: the market refunds; the challenger gets the bond back plus a
    /// reward of min(feePool, CHALLENGE_BOND).
    function resolveChallenge(uint256 marketId, bool confirmed) external onlyProposer nonReentrant exists(marketId) {
        Market storage m = _markets[marketId];
        if (m.status != Status.Challenged) revert NotChallenged();
        if (block.timestamp >= uint256(m.challengeEndsAt) + RESOLVE_TIMEOUT) revert TooLate();

        emit ChallengeResolved(marketId, confirmed);
        if (confirmed) {
            feePool += CHALLENGE_BOND;
            _settle(marketId, m);
        } else {
            uint256 reward = feePool < CHALLENGE_BOND ? feePool : CHALLENGE_BOND;
            feePool -= reward;
            m.status = Status.Refunding;
            _send(m.challenger, CHALLENGE_BOND + reward);
        }
    }

    function pause() external onlyOwner {
        if (paused) revert IsPaused();
        paused = true;
        emit Paused();
    }

    function unpause() external onlyOwner {
        if (!paused) revert NotPaused();
        paused = false;
        emit Unpaused();
    }

    // --------------------------------------------------------------- public

    /// @notice Stake on YES or NO. Caps: MAX_STAKE_PER_WALLET across both sides of one
    /// market, MAX_POOL per side. Needs a prior `approve`.
    function stake(uint256 marketId, bool yes, uint256 amount) external whenNotPaused nonReentrant exists(marketId) {
        Market storage m = _markets[marketId];
        if (m.status != Status.Open) revert NotOpen();
        if (block.timestamp >= m.closesAt) revert MarketClosed();
        if (amount == 0) revert ZeroAmount();

        Stake storage s = _stakes[marketId][msg.sender];
        if (s.yes + s.no + amount > MAX_STAKE_PER_WALLET) revert WalletCapExceeded();
        if (yes) {
            if (m.yesPool + amount > MAX_POOL) revert PoolCapExceeded();
            m.yesPool += amount;
            s.yes += amount;
        } else {
            if (m.noPool + amount > MAX_POOL) revert PoolCapExceeded();
            m.noPool += amount;
            s.no += amount;
        }
        emit Staked(marketId, msg.sender, yes, amount);
        _pull(msg.sender, amount);
    }

    /// @notice Dispute a proposal inside the challenge window. Posts CHALLENGE_BOND.
    function challenge(uint256 marketId) external nonReentrant exists(marketId) {
        Market storage m = _markets[marketId];
        if (m.status != Status.Proposed) revert NotProposed();
        if (block.timestamp >= m.challengeEndsAt) revert WindowClosed();
        m.status = Status.Challenged;
        m.challenger = msg.sender;
        emit Challenged(marketId, msg.sender);
        _pull(msg.sender, CHALLENGE_BOND);
    }

    /// @notice Finalize a proposal whose window passed with no challenge. Anyone may call.
    /// `claim` and `refund` do this on their own; this exists so a market can show as
    /// settled before anyone claims.
    function settle(uint256 marketId) external exists(marketId) {
        Market storage m = _markets[marketId];
        if (m.status != Status.Proposed) revert NotProposed();
        if (block.timestamp < m.challengeEndsAt) revert WindowOpen();
        _settle(marketId, m);
    }

    /// @notice Escape hatch when the proposer goes silent. Anyone may call.
    /// Open with no proposal `RESOLVE_TIMEOUT` after `closesAt`, or Challenged with no
    /// answer `RESOLVE_TIMEOUT` after `challengeEndsAt`: the market goes to Refunding and a
    /// challenger gets the bond back (no reward). Works while paused.
    function expire(uint256 marketId) external nonReentrant exists(marketId) {
        if (!_maybeExpire(marketId, _markets[marketId])) revert NotExpirable();
    }

    /// @notice Winners collect stake plus share. Settles first if the window has passed.
    function claim(uint256 marketId) external nonReentrant exists(marketId) {
        Market storage m = _markets[marketId];
        _maybeSettle(marketId, m);
        if (m.status != Status.Settled || m.proposed == Outcome.Invalid) revert NotClaimable();
        if (claimed[marketId][msg.sender]) revert AlreadyClaimed();

        Stake storage s = _stakes[marketId][msg.sender];
        bool yesWon = m.proposed == Outcome.Yes;
        uint256 mine = yesWon ? s.yes : s.no;
        if (mine == 0) revert NothingToClaim();
        uint256 winningPool = yesWon ? m.yesPool : m.noPool;

        Payout storage p = payouts[marketId];
        uint256 paidStake = p.paidStake + mine;
        uint256 share;
        if (paidStake == winningPool) {
            // last winner takes whatever rounding left behind
            share = p.distributable - p.paidShare;
        } else {
            share = (mine * p.distributable) / winningPool;
        }
        claimed[marketId][msg.sender] = true;
        p.paidStake = paidStake;
        p.paidShare += share;

        uint256 amount = mine + share;
        emit Claimed(marketId, msg.sender, amount);
        _send(msg.sender, amount);
    }

    /// @notice Get stakes back when a market is Refunding, settled Invalid, or still
    /// Open while the contract is paused. Settles first if the window has passed, and
    /// expires the market first if the proposer missed `RESOLVE_TIMEOUT`.
    function refund(uint256 marketId) external nonReentrant exists(marketId) {
        Market storage m = _markets[marketId];
        _maybeExpire(marketId, m);
        _maybeSettle(marketId, m);
        Stake storage s = _stakes[marketId][msg.sender];
        uint256 amount = s.yes + s.no;

        if (m.status == Status.Refunding || (m.status == Status.Settled && m.proposed == Outcome.Invalid)) {
            if (claimed[marketId][msg.sender]) revert AlreadyClaimed();
            if (amount == 0) revert NothingToRefund();
            claimed[marketId][msg.sender] = true;
        } else if (m.status == Status.Open && paused) {
            if (amount == 0) revert NothingToRefund();
            // The market may reopen on unpause, so take the stake out of the pools.
            m.yesPool -= s.yes;
            m.noPool -= s.no;
            s.yes = 0;
            s.no = 0;
        } else {
            revert NotRefundable();
        }

        emit Refunded(marketId, msg.sender, amount);
        _send(msg.sender, amount);
    }

    // ---------------------------------------------------------------- views

    function markets(uint256 marketId) external view exists(marketId) returns (Market memory) {
        return _markets[marketId];
    }

    function stakeOf(uint256 marketId, address who) external view returns (uint256 yes, uint256 no) {
        Stake storage s = _stakes[marketId][who];
        return (s.yes, s.no);
    }

    function marketCount() external view returns (uint256) {
        return _markets.length;
    }

    // ------------------------------------------------------------- internal

    function _maybeSettle(uint256 marketId, Market storage m) internal {
        if (m.status == Status.Proposed && block.timestamp >= m.challengeEndsAt) {
            _settle(marketId, m);
        }
    }

    /// @dev Moves a market the proposer abandoned to Refunding. Returns true if it did.
    function _maybeExpire(uint256 marketId, Market storage m) internal returns (bool) {
        Status st = m.status;
        if (st == Status.Open) {
            if (block.timestamp < uint256(m.closesAt) + RESOLVE_TIMEOUT) return false;
            m.status = Status.Refunding;
            emit Expired(marketId);
            return true;
        }
        if (st == Status.Challenged) {
            if (block.timestamp < uint256(m.challengeEndsAt) + RESOLVE_TIMEOUT) return false;
            m.status = Status.Refunding;
            emit Expired(marketId);
            _send(m.challenger, CHALLENGE_BOND);
            return true;
        }
        return false;
    }

    function _settle(uint256 marketId, Market storage m) internal {
        Outcome outcome = m.proposed;
        if (outcome == Outcome.Invalid) {
            m.status = Status.Settled;
        } else {
            bool yesWon = outcome == Outcome.Yes;
            uint256 winningPool = yesWon ? m.yesPool : m.noPool;
            if (winningPool == 0) {
                m.status = Status.Refunding;
            } else {
                uint256 losingPool = yesWon ? m.noPool : m.yesPool;
                uint256 fee = (losingPool * FEE_BPS) / BPS;
                feePool += fee;
                payouts[marketId].distributable = losingPool - fee;
                m.status = Status.Settled;
            }
        }
        emit Settled(marketId, outcome);
    }

    function _pull(address from, uint256 amount) internal {
        if (!token.transferFrom(from, address(this), amount)) revert TransferFailed();
    }

    function _send(address to, uint256 amount) internal {
        if (!token.transfer(to, amount)) revert TransferFailed();
    }
}
