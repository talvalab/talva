// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import "../consumer/DevnetAccounts.sol";

/// @notice An irrevocable, fully funded native TLV stream to one account.
contract TalvaFlow is DevnetAccounts {
    address public immutable recipient;
    uint256 public immutable total;
    uint256 public immutable start;
    uint256 public immutable duration;
    uint256 public paid;
    error Terms();
    error NothingVested();
    event Opened(address indexed sender, address indexed recipient, uint256 total, uint256 start, uint256 duration);
    event Paid(address indexed recipient, uint256 amount, uint256 paid);

    constructor(address recipient_, uint256 duration_) payable {
        _onlyDevnet();
        _plainPQ(msg.sender);
        _plainPQ(recipient_);
        if (msg.sender == recipient_ || msg.value == 0 || msg.value > type(uint112).max ||
            duration_ < 2 || duration_ > 1_000_000) revert Terms();
        recipient = recipient_;
        total = msg.value;
        start = block.number;
        duration = duration_;
        emit Opened(msg.sender, recipient, total, start, duration);
    }

    function claimable() public view returns (uint256) {
        uint256 elapsed = block.number - start;
        return (elapsed >= duration ? total : total * elapsed / duration) - paid;
    }

    function claim() external returns (uint256 amount) {
        _plainPQ(msg.sender);
        _plainPQ(recipient);
        amount = claimable();
        if (amount == 0) revert NothingVested();
        paid += amount;
        _pay(recipient, amount);
        emit Paid(recipient, amount, paid);
    }
}
