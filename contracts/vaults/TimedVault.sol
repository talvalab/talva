// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

/// @notice Optional, single-use devnet TLV escrow. No proxy, manager, oracle or automatic payout.
contract TimedVault {
    enum Mode { TimedTransfer, Inactivity }
    enum State { Open, Claimed, Cancelled }

    uint256 public constant MIN_DELAY = 1 hours;
    uint256 public constant MAX_DELAY = 3650 days;
    address public immutable owner;
    address public immutable beneficiary;
    uint256 public immutable principal;
    uint256 public immutable delay;
    Mode public immutable mode;
    uint256 public unlockAt;
    State public state;

    error InvalidTerms();
    error NotRegistered();
    error Denied();
    error PaymentFailed();

    event Opened(address indexed owner, address indexed beneficiary, uint256 amount,
                 Mode mode, uint256 delay, uint256 unlockAt);
    event Extended(uint256 oldUnlockAt, uint256 newUnlockAt);
    event Released(State indexed outcome, address indexed payee, uint256 amount);

    constructor(address recipient, uint256 amount, uint256 secondsDelay, Mode kind) payable {
        if (block.chainid != 771811 || msg.value != amount || amount == 0 ||
            recipient == msg.sender || secondsDelay < MIN_DELAY || secondsDelay > MAX_DELAY)
            revert InvalidTerms();
        _registered(msg.sender);
        _registered(recipient);
        owner = msg.sender;
        beneficiary = recipient;
        principal = amount;
        mode = kind;
        delay = secondsDelay;
        unlockAt = block.timestamp + secondsDelay;
        emit Opened(msg.sender, recipient, amount, kind, secondsDelay, unlockAt);
    }

    function _registered(address account) private view {
        (bool ok, bytes memory out) = address(0x101).staticcall{gas: 30_000}(
            abi.encodeWithSignature("isPQAccount(address)", account));
        if (account == address(0) || !ok || out.length != 32 || !abi.decode(out, (bool)))
            revert NotRegistered();
    }

    /// @dev Only an explicit on-chain heartbeat refreshes an inactivity timer.
    function checkIn() external {
        if (state != State.Open || mode != Mode.Inactivity || msg.sender != owner ||
            block.timestamp >= unlockAt) revert Denied();
        _registered(msg.sender);
        uint256 next = block.timestamp + delay;
        if (next <= unlockAt) revert Denied();
        emit Extended(unlockAt, next);
        unlockAt = next;
    }

    function cancel() external {
        if (msg.sender != owner) revert Denied();
        _release(State.Cancelled);
    }

    function claim() external {
        if (msg.sender != beneficiary || block.timestamp < unlockAt) revert Denied();
        _release(State.Claimed);
    }

    function _release(State outcome) private {
        if (state != State.Open) revert Denied();
        _registered(msg.sender);
        state = outcome;
        emit Released(outcome, msg.sender, principal);
        (bool paid,) = payable(msg.sender).call{value: principal}("");
        if (!paid) revert PaymentFailed();
    }
}
