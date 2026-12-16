// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import "../consumer/DevnetAccounts.sol";

/// @notice Optional, fully funded native test-TLV installments with no wallet allowance.
contract TalvaIntent is DevnetAccounts {
    uint256 public constant MAX_SLOTS = 256;
    uint256 public constant MAX_HORIZON = 2_592_000;

    struct Schedule {
        address executor;
        address recipient;
        uint256 installment;
        uint256 start;
        uint256 interval;
        uint256 expiry;
        uint256 remaining;
        uint256 nextSlot;
        bool closed;
    }

    mapping(address => uint256) public lastNonce;
    mapping(address => mapping(uint256 => Schedule)) public schedules;
    uint256 public totalLocked;

    error InvalidSchedule();
    error WrongNonce();
    error WrongSlot();
    error Unauthorized();
    error Inactive();

    event Scheduled(address indexed owner, uint256 indexed nonce, address indexed executor, address recipient,
                    uint256 installment, uint256 start, uint256 interval, uint256 expiry, uint256 funded);
    event Paid(address indexed owner, uint256 indexed nonce, uint256 indexed slot, address recipient,
               uint256 amount, uint256 remaining);
    event Closed(address indexed owner, uint256 indexed nonce, uint256 refund);

    constructor() {
        _onlyDevnet();
        _plainPQ(msg.sender);
    }

    /// @notice The owner supplies the exact sum for all periods when opting in.
    function open(uint256 nonce, address executor, address recipient, uint256 installment,
                  uint256 start, uint256 interval, uint256 expiry) external payable {
        _onlyDevnet();
        _plainPQ(msg.sender);
        if (nonce != lastNonce[msg.sender] + 1) revert WrongNonce();
        if (executor == msg.sender || recipient == msg.sender || recipient == executor ||
            installment == 0 || start <= block.number || expiry <= start ||
            expiry - block.number > MAX_HORIZON || interval == 0 ||
            (expiry - start) % interval != 0) revert InvalidSchedule();
        uint256 slots = (expiry - start) / interval;
        if (slots > MAX_SLOTS || msg.value / slots != installment || msg.value % slots != 0)
            revert InvalidSchedule();
        _plainPQ(executor);
        _plainPQ(recipient);
        lastNonce[msg.sender] = nonce;
        schedules[msg.sender][nonce] = Schedule(executor, recipient, installment, start, interval,
                                                expiry, msg.value, 0, false);
        totalLocked += msg.value;
        emit Scheduled(msg.sender, nonce, executor, recipient, installment, start, interval, expiry, msg.value);
    }

    /// @dev Missed slots cannot be caught up or accelerated. Old slot requests stay invalid.
    function execute(address owner, uint256 nonce, uint256 slot) external {
        _onlyDevnet();
        Schedule storage s = schedules[owner][nonce];
        if (s.closed || block.number < s.start || block.number >= s.expiry) revert Inactive();
        if (msg.sender != s.executor) revert Unauthorized();
        if (slot < s.nextSlot || slot != (block.number - s.start) / s.interval) revert WrongSlot();
        _plainPQ(msg.sender);
        _plainPQ(owner);
        _plainPQ(s.recipient);
        s.nextSlot = slot + 1;
        s.remaining -= s.installment;
        totalLocked -= s.installment;
        if (s.remaining == 0) s.closed = true;
        _pay(s.recipient, s.installment);
        emit Paid(owner, nonce, slot, s.recipient, s.installment, s.remaining);
        if (s.closed) emit Closed(owner, nonce, 0);
    }

    /// @notice The owner can recover all undistributed funds, including skipped slots.
    function revoke(uint256 nonce) external {
        _onlyDevnet();
        _plainPQ(msg.sender);
        _close(msg.sender, nonce);
    }

    /// @notice Any registered caller can return expired funds only to the original owner.
    function expire(address owner, uint256 nonce) external {
        _onlyDevnet();
        _plainPQ(msg.sender);
        _plainPQ(owner);
        if (block.number < schedules[owner][nonce].expiry) revert Inactive();
        _close(owner, nonce);
    }

    function _close(address owner, uint256 nonce) private {
        Schedule storage s = schedules[owner][nonce];
        if (s.closed || s.remaining == 0) revert Inactive();
        uint256 refund = s.remaining;
        s.closed = true;
        s.remaining = 0;
        totalLocked -= refund;
        _pay(owner, refund);
        emit Closed(owner, nonce, refund);
    }
}
