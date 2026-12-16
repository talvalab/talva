// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import "../consumer/DevnetAccounts.sol";

/// @notice One funded development grant. A project ballot confers no consensus or company rights.
contract TalvaGrant is DevnetAccounts {
    address public immutable sponsor;
    address public immutable recipient;
    bytes32 public immutable proposalHash;
    uint256 public immutable budget;
    uint256 public immutable threshold;
    uint256 public immutable closes;
    uint256 public immutable unlock;
    uint256 public approvals;
    uint256 public rejections;
    bool public settled;
    enum Choice { Excluded, Eligible, Yes, No }
    mapping(address => Choice) public votes;
    error Terms();
    error Denied();
    event Proposed(bytes32 indexed proposal, address indexed recipient, uint256 budget, address[] voters);
    event Voted(address indexed voter, bool approve);
    event Settled(address indexed payee, uint256 budget, bool passed);

    constructor(address recipient_, bytes32 proposalHash_, address[] memory voters, uint256 votingBlocks, uint256 delay)
        payable
    {
        _onlyDevnet();
        _plainPQ(msg.sender);
        _plainPQ(recipient_);
        if (msg.sender == recipient_ || msg.value == 0 || proposalHash_ == bytes32(0) ||
            voters.length < 3 || voters.length > 15 || votingBlocks < 4 || votingBlocks > 100_000 ||
            delay < 2 || delay > 100_000) revert Terms();
        for (uint256 i; i < voters.length; ++i) {
            address voter = voters[i];
            _plainPQ(voter);
            if (voter == msg.sender || voter == recipient_ || votes[voter] != Choice.Excluded) revert Terms();
            votes[voter] = Choice.Eligible;
        }
        sponsor = msg.sender;
        recipient = recipient_;
        proposalHash = proposalHash_;
        budget = msg.value;
        threshold = voters.length / 2 + 1;
        closes = block.number + votingBlocks;
        unlock = closes + delay;
        emit Proposed(proposalHash_, recipient_, budget, voters);
    }

    function vote(bytes32 expectedProposal, bool approve) external {
        if (votes[msg.sender] != Choice.Eligible || block.number >= closes || expectedProposal != proposalHash) {
            revert Denied();
        }
        _plainPQ(msg.sender);
        votes[msg.sender] = approve ? Choice.Yes : Choice.No;
        if (approve) ++approvals;
        else ++rejections;
        emit Voted(msg.sender, approve);
    }

    function settle() external {
        if (settled || block.number < unlock) revert Denied();
        _plainPQ(msg.sender);
        bool passed = approvals >= threshold;
        address payee = passed ? recipient : sponsor;
        _plainPQ(payee);
        settled = true;
        _pay(payee, budget);
        emit Settled(payee, budget, passed);
    }
}
