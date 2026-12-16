// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import "./TestAsset.sol";

/// @notice One fixed-term bilateral TFX loan. Collateral is a negotiated TLV amount, with no price oracle.
contract TalvaLend is TestAsset {
    enum Stage { Proposed, Funded, Borrowed, Repaid, Defaulted, Cancelled }
    Stage public stage;
    address public immutable lender;
    address public immutable borrower;
    uint256 public immutable principal;
    uint256 public immutable due;
    uint256 public immutable collateral;
    uint256 public immutable offerEnd;
    uint256 public immutable tenor;
    uint256 public dueHeight;

    error Terms();
    error Denied();
    event Transition(Stage indexed stage, uint256 dueHeight);

    constructor(address asset, address borrower_, uint256 amount, uint256 repayment,
                uint256 collateral_, uint256 offerWindow, uint256 term) TestAsset(asset)
    {
        _plainPQ(borrower_);
        if (borrower_ == msg.sender || amount == 0 || amount > token.totalSupply() ||
            repayment < amount || repayment > 2 * amount || repayment > token.totalSupply() ||
            collateral_ == 0 || collateral_ > type(uint112).max ||
            offerWindow < 4 || offerWindow > 1000 || term < 4 || term > 1_000_000) revert Terms();
        lender = msg.sender;
        borrower = borrower_;
        principal = amount;
        due = repayment;
        collateral = collateral_;
        offerEnd = block.number + offerWindow;
        tenor = term;
    }

    function fund() external {
        if (stage != Stage.Proposed || msg.sender != lender || block.number >= offerEnd) revert Denied();
        _plainPQ(lender);
        stage = Stage.Funded;
        _collect(principal);
        emit Transition(stage, 0);
    }

    /// @dev The offer is binding until expiry. Anyone can return an unclaimed offer to the lender.
    function reclaim() external {
        if (stage != Stage.Funded || block.number < offerEnd) revert Denied();
        _plainPQ(msg.sender);
        stage = Stage.Cancelled;
        _deliver(lender, principal);
        emit Transition(stage, 0);
    }

    function borrow() external payable {
        if (stage != Stage.Funded || block.number >= offerEnd || msg.sender != borrower ||
            msg.value != collateral) revert Denied();
        stage = Stage.Borrowed;
        dueHeight = block.number + tenor;
        _deliver(borrower, principal);
        emit Transition(stage, dueHeight);
    }

    function repay() external {
        if (stage != Stage.Borrowed || block.number >= dueHeight || msg.sender != borrower) revert Denied();
        _plainPQ(borrower);
        stage = Stage.Repaid;
        _collect(due);
        _deliver(lender, due);
        _pay(borrower, collateral);
        emit Transition(stage, dueHeight);
    }

    function settleDefault() external {
        if (stage != Stage.Borrowed || block.number < dueHeight) revert Denied();
        _plainPQ(msg.sender);
        _plainPQ(lender);
        stage = Stage.Defaulted;
        _pay(lender, collateral);
        emit Transition(stage, dueHeight);
    }
}
