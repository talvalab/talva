// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import "../consumer/DevnetAccounts.sol";

/// @notice Single, finite test-TLV spending program. No upgrades or external administration.
contract TalvaDAO is DevnetAccounts {
    uint256 public constant THRESHOLD = 5;
    uint256 public constant VOTING = 2 days;
    uint256 public constant DELAY = 7 days;
    uint256 public constant WINDOW = 2 days;
    uint256 public constant TERM = 90 days;

    enum Phase { Unknown, Voting, Failed, Waiting, Ready, Paid, Expired, Cancelled }
    struct Proposal {
        address proposer;
        address recipient;
        uint256 amount;
        bytes32 briefHash;
        uint256 voteEnd;
        uint8 yes;
        uint8 no;
        bool cancelled;
        bool paid;
        bool released;
    }

    address public immutable sponsor;
    uint256 public immutable principal;
    uint256 public immutable cap;
    uint256 public immutable endsAt;
    address[9] public council;
    mapping(address => bool) public member;
    mapping(address => uint256) public nextProposalAt;
    mapping(bytes32 => Proposal) public proposals;
    mapping(bytes32 => bytes32) public briefToId;
    mapping(bytes32 => mapping(address => bool)) public voted;
    uint256 public available;
    uint256 public reserved;
    uint256 public disbursed;
    bool public closed;

    error InvalidTerms();
    error NotMember();
    error WrongPhase();
    error AlreadyVoted();
    error InsufficientAvailable();

    event Opened(address indexed sponsor, address[9] council, uint256 principal, uint256 cap, uint256 endsAt);
    event Proposed(bytes32 indexed id, address indexed proposer, address indexed recipient, uint256 amount,
                   bytes32 briefHash, uint256 voteEnd, uint256 executionStart, uint256 executionEnd);
    event Voted(bytes32 indexed id, address indexed voter, bool approve);
    event Reserved(bytes32 indexed id, uint256 amount);
    event Cancelled(bytes32 indexed id);
    event Released(bytes32 indexed id, uint256 amount);
    event Paid(bytes32 indexed id, address indexed recipient, uint256 amount);
    event Closed(address indexed sponsor, uint256 refund);

    constructor(address[9] memory voters, uint256 payoutCap) payable {
        _onlyDevnet();
        _plainPQ(msg.sender);
        if (payoutCap == 0 || payoutCap > msg.value) revert InvalidTerms();
        for (uint256 i; i < voters.length; ++i) {
            address voter = voters[i];
            if (member[voter] || voter == msg.sender) revert InvalidTerms();
            _plainPQ(voter);
            member[voter] = true;
            council[i] = voter;
        }
        sponsor = msg.sender;
        principal = available = msg.value;
        cap = payoutCap;
        endsAt = block.timestamp + TERM;
        emit Opened(msg.sender, voters, msg.value, payoutCap, endsAt);
    }

    modifier participant() {
        _onlyDevnet();
        _plainPQ(msg.sender);
        _;
    }

    function phase(bytes32 id) public view returns (Phase) {
        Proposal storage p = proposals[id];
        if (p.proposer == address(0)) return Phase.Unknown;
        if (p.cancelled) return Phase.Cancelled;
        if (p.paid) return Phase.Paid;
        if (block.timestamp < p.voteEnd) return Phase.Voting;
        if (p.yes < THRESHOLD) return Phase.Failed;
        if (block.timestamp < p.voteEnd + DELAY) return Phase.Waiting;
        if (block.timestamp < p.voteEnd + DELAY + WINDOW) return Phase.Ready;
        return Phase.Expired;
    }

    /// @dev The public brief must have a unique digest. No proposal fields can be edited.
    function propose(address recipient, uint256 amount, bytes32 briefHash)
        external participant returns (bytes32 id)
    {
        if (!member[msg.sender]) revert NotMember();
        uint256 voteEnd = block.timestamp + VOTING;
        if (block.timestamp < nextProposalAt[msg.sender] || voteEnd + DELAY + WINDOW > endsAt)
            revert WrongPhase();
        if (amount == 0 || amount > cap || member[recipient] || recipient == sponsor ||
            briefHash == bytes32(0) || briefToId[briefHash] != bytes32(0)) revert InvalidTerms();
        _plainPQ(recipient);
        id = keccak256(abi.encode("TALVA/treasury/1", block.chainid, address(this),
                                 msg.sender, recipient, amount, briefHash, voteEnd));
        if (id == bytes32(0) || proposals[id].proposer != address(0)) revert InvalidTerms();
        proposals[id] = Proposal(msg.sender, recipient, amount, briefHash, voteEnd, 0, 0, false, false, false);
        briefToId[briefHash] = id;
        nextProposalAt[msg.sender] = voteEnd;
        emit Proposed(id, msg.sender, recipient, amount, briefHash, voteEnd, voteEnd + DELAY, voteEnd + DELAY + WINDOW);
    }

    function cancel(bytes32 id) external participant {
        Proposal storage p = proposals[id];
        if (msg.sender != p.proposer || phase(id) != Phase.Voting || p.yes + p.no != 0) revert WrongPhase();
        p.cancelled = true;
        emit Cancelled(id);
    }

    function vote(bytes32 id, bool approve) external participant {
        if (!member[msg.sender]) revert NotMember();
        if (phase(id) != Phase.Voting) revert WrongPhase();
        if (voted[id][msg.sender]) revert AlreadyVoted();
        Proposal storage p = proposals[id];
        voted[id][msg.sender] = true;
        if (approve) {
            ++p.yes;
            // A single proposer cannot reserve funds. The fifth yes binds the full amount.
            if (p.yes == THRESHOLD) {
                if (available < p.amount) revert InsufficientAvailable();
                available -= p.amount;
                reserved += p.amount;
                emit Reserved(id, p.amount);
            }
        } else {
            ++p.no;
        }
        emit Voted(id, msg.sender, approve);
    }

    /// @notice Anyone registered may trigger the exact payment in its execution window.
    function execute(bytes32 id) external participant {
        if (phase(id) != Phase.Ready) revert WrongPhase();
        Proposal storage p = proposals[id];
        _plainPQ(p.recipient);
        p.paid = true;
        reserved -= p.amount;
        disbursed += p.amount;
        _pay(p.recipient, p.amount);
        emit Paid(id, p.recipient, p.amount);
    }

    function releaseExpired(bytes32 id) external participant {
        Proposal storage p = proposals[id];
        if (closed || phase(id) != Phase.Expired || p.released) revert WrongPhase();
        p.released = true;
        reserved -= p.amount;
        available += p.amount;
        emit Released(id, p.amount);
    }

    /// @dev Every execution window has ended. Return unused principal only to the fixed sponsor.
    function close() external participant {
        if (closed || block.timestamp < endsAt) revert WrongPhase();
        _plainPQ(sponsor);
        closed = true;
        uint256 refund = available + reserved;
        available = reserved = 0;
        if (refund != 0) _pay(sponsor, refund);
        emit Closed(sponsor, refund);
    }
}
