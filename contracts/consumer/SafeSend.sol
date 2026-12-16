// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import "./DevnetAccounts.sol";

/// @notice One explicitly funded, single-use delayed TLV payment on the development network.
contract SafeSend is DevnetAccounts {
    enum State { Pending, Settled, Returned }

    uint256 public constant MIN_DELAY_BLOCKS = 3;
    uint256 public constant MAX_DELAY_BLOCKS = 2_592_000;
    address public immutable sender;
    address public immutable payout;
    address public immutable returnActor;
    address public immutable coldReturn;
    uint256 public immutable principal;
    uint256 public immutable unlockHeight;
    State public state;

    error InvalidTerms();
    error NotPending();
    error OutsideWindow();
    error WrongReturnActor();

    event Opened(address indexed sender, address indexed payout, address indexed returnActor,
                 address coldReturn, uint256 principal, uint256 unlockHeight);
    event Closed(State indexed outcome, address indexed recipient, uint256 principal);

    constructor(address payout_, address returnActor_, address coldReturn_, uint256 delayBlocks) payable {
        _onlyDevnet();
        if (msg.value == 0 || delayBlocks < MIN_DELAY_BLOCKS || delayBlocks > MAX_DELAY_BLOCKS ||
            msg.sender == payout_ || msg.sender == returnActor_ || msg.sender == coldReturn_ ||
            payout_ == returnActor_ || payout_ == coldReturn_ || returnActor_ == coldReturn_) revert InvalidTerms();
        _plainPQ(msg.sender);
        _plainPQ(payout_);
        _plainPQ(returnActor_);
        _plainPQ(coldReturn_);
        sender = msg.sender;
        payout = payout_;
        returnActor = returnActor_;
        coldReturn = coldReturn_;
        principal = msg.value;
        unlockHeight = block.number + delayBlocks;
        emit Opened(msg.sender, payout_, returnActor_, coldReturn_, msg.value, unlockHeight);
    }

    /// @notice Only the return authority, strictly before maturity; no ability to change the destination.
    function returnToCold() external {
        if (state != State.Pending) revert NotPending();
        if (block.number >= unlockHeight) revert OutsideWindow();
        if (msg.sender != returnActor) revert WrongReturnActor();
        _plainPQ(msg.sender);
        _close(State.Returned, coldReturn);
    }

    /// @notice Callable from maturity onward; only the original payout can receive the principal.
    function settle() external {
        if (state != State.Pending) revert NotPending();
        if (block.number < unlockHeight) revert OutsideWindow();
        _close(State.Settled, payout);
    }

    function _close(State outcome, address recipient) private {
        _plainPQ(recipient);
        state = outcome;
        _pay(recipient, principal);
        emit Closed(outcome, recipient, principal);
    }
}
