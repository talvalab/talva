// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

/// @notice Opt-in, single-recipient, test-TLV escrow with non-transferable spending authority.
/// @dev Uses UTC calendar days derived from consensus block time, not a rolling 24-hour limit.
contract SpendPass {
    uint256 public constant DEVNET_CHAIN = 771811;
    uint256 public constant MAX_DURATION = 365 days;

    address public immutable depositor;
    address public immutable delegate;
    address public immutable recipient;
    uint256 public immutable principal;
    uint256 public immutable dailyCap;
    uint256 public immutable expiresAt;

    uint256 public remaining;
    uint256 public spentDay;
    uint256 public spentToday;
    uint256 public nextSequence = 1;
    bool public closed;

    error InvalidTerms();
    error NotRegistered();
    error Unauthorized();
    error Inactive();
    error WrongSequence();
    error LimitExceeded();
    error PaymentFailed();

    event Created(address indexed depositor, address indexed delegate, address indexed recipient,
                  uint256 principal, uint256 dailyCap, uint256 expiresAt);
    event Spent(uint256 indexed sequence, uint256 amount, uint256 utcDay, uint256 remaining);
    event Closed(uint256 refunded);

    constructor(address spender, address payee, uint256 cap, uint256 expiry) payable {
        if (block.chainid != DEVNET_CHAIN || msg.value == 0 || cap == 0 || cap > msg.value ||
            expiry <= block.timestamp || expiry - block.timestamp > MAX_DURATION ||
            spender == msg.sender || payee == msg.sender || spender == payee) revert InvalidTerms();
        _requireRegistered(msg.sender);
        _requireRegistered(spender);
        _requireRegistered(payee);
        depositor = msg.sender;
        delegate = spender;
        recipient = payee;
        principal = msg.value;
        remaining = msg.value;
        dailyCap = cap;
        expiresAt = expiry;
        emit Created(msg.sender, spender, payee, msg.value, cap, expiry);
    }

    /// @notice Send only to the immutable recipient; no allowance on any outside account.
    function spend(uint256 requestedSequence, uint256 amount) external {
        if (msg.sender != delegate) revert Unauthorized();
        if (closed || block.timestamp >= expiresAt) revert Inactive();
        if (requestedSequence != nextSequence) revert WrongSequence();
        _requireRegistered(msg.sender);
        _requireRegistered(recipient);
        uint256 day = block.timestamp / 1 days;
        if (day < spentDay) revert Inactive();
        uint256 used = day == spentDay ? spentToday : 0;
        if (amount == 0 || amount > remaining || amount > dailyCap - used) revert LimitExceeded();

        remaining -= amount;
        spentDay = day;
        spentToday = used + amount;
        nextSequence = requestedSequence + 1;
        emit Spent(requestedSequence, amount, day, remaining);
        _pay(recipient, amount);
    }

    /// @notice Close permanently and refund only the undistributed escrow to the depositor.
    /// @dev Expiry stops spending even if nobody sends a close transaction.
    function revoke() external {
        if (msg.sender != depositor) revert Unauthorized();
        if (closed) revert Inactive();
        _requireRegistered(depositor);
        uint256 refund = remaining;
        closed = true;
        remaining = 0;
        emit Closed(refund);
        if (refund != 0) _pay(depositor, refund);
    }

    function _requireRegistered(address account) private view {
        // This implementation intentionally does not call arbitrary recipient code.
        if (account == address(0) || account.code.length != 0) revert NotRegistered();
        (bool ok, bytes memory data) = address(0x101).staticcall{gas: 30_000}(
            abi.encodeWithSignature("isPQAccount(address)", account));
        if (!ok || data.length != 32 || !abi.decode(data, (bool))) revert NotRegistered();
    }

    function _pay(address to, uint256 amount) private {
        (bool ok,) = payable(to).call{value: amount}("");
        if (!ok) revert PaymentFailed();
    }
}
