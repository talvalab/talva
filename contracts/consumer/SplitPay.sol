// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import "./DevnetAccounts.sol";

/// @notice Atomic exact-value native TLV distribution to two through eight PQ accounts.
contract SplitPay is DevnetAccounts {
    uint256 public constant MAX_RECIPIENTS = 8;

    error InvalidSplit();
    error DuplicateRecipient(address recipient);
    event Split(address indexed payer, uint256 total, uint256 recipientCount);
    event Share(address indexed payer, address indexed recipient, uint256 amount);

    constructor() {
        _onlyDevnet();
        _plainPQ(msg.sender);
    }

    function split(address[] calldata recipients, uint256[] calldata amounts) external payable {
        _onlyDevnet();
        _plainPQ(msg.sender);
        uint256 count = recipients.length;
        if (count < 2 || count > MAX_RECIPIENTS || count != amounts.length || msg.value == 0) revert InvalidSplit();
        uint256 remaining = msg.value;
        for (uint256 i; i < count; ++i) {
            address recipient = recipients[i];
            uint256 amount = amounts[i];
            if (recipient == msg.sender || amount == 0 || amount > remaining) revert InvalidSplit();
            _plainPQ(recipient);
            for (uint256 j; j < i; ++j) {
                if (recipients[j] == recipient) revert DuplicateRecipient(recipient);
            }
            remaining -= amount;
        }
        if (remaining != 0) revert InvalidSplit();

        for (uint256 i; i < count; ++i) {
            _pay(recipients[i], amounts[i]);
            emit Share(msg.sender, recipients[i], amounts[i]);
        }
        emit Split(msg.sender, msg.value, count);
    }
}
