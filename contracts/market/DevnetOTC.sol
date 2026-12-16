// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import "../consumer/DevnetAccounts.sol";

/// @dev Disposable ERC-20 fixture for one DevnetOTC experiment. No issuer assets.
/// The only spender is the fixture's creator. Only zero or one exact lot may be approved.
contract DemoLot is DevnetAccounts {
    address public immutable market;
    uint256 public immutable lot;
    uint256 public constant totalSupply = 1_000_000_000_000;
    uint8 public constant decimals = 6;
    string public symbol;
    string public name;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 amount);
    event Approval(address indexed owner, address indexed spender, uint256 amount);
    error InvalidApproval();
    error InvalidLot();

    constructor(address holder, uint256 amount, bool base) {
        _onlyDevnet();
        _plainPQ(holder);
        if (amount == 0 || amount > totalSupply) revert InvalidLot();
        market = msg.sender;
        lot = amount;
        symbol = base ? "LOT_A" : "LOT_B";
        name = base ? "Devnet Lot A" : "Devnet Lot B";
        balanceOf[holder] = totalSupply;
        emit Transfer(address(0), holder, totalSupply);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        _plainPQ(msg.sender);
        if (spender != market || (amount != 0 && (amount != lot || allowance[msg.sender][spender] != 0)))
            revert InvalidApproval();
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address recipient, uint256 amount) external returns (bool) {
        _move(msg.sender, recipient, amount);
        return true;
    }

    function transferFrom(address owner, address recipient, uint256 amount) external returns (bool) {
        if (msg.sender != market || amount != lot || allowance[owner][msg.sender] != lot)
            revert InvalidApproval();
        allowance[owner][msg.sender] = 0;
        emit Approval(owner, msg.sender, 0);
        _move(owner, recipient, amount);
        return true;
    }

    function _move(address owner, address recipient, uint256 amount) private {
        _plainPQ(owner);
        _plainPQ(recipient);
        balanceOf[owner] -= amount;
        balanceOf[recipient] += amount;
        emit Transfer(owner, recipient, amount);
    }
}

/// @notice Local experiment: one order, one named counterparty, no replaceable token addresses.
contract DevnetOTC is DevnetAccounts {
    enum State { Open, Filled, Cancelled }
    State public state;
    address public immutable maker;
    address public immutable taker;
    DemoLot public immutable base;
    DemoLot public immutable quote;
    uint256 public immutable sell;
    uint256 public immutable buy;
    uint256 public immutable expiresAt;

    error InvalidTerms();
    error Denied();
    error IncorrectSettlement();
    event Offered(address indexed maker, address indexed taker, address base, address quote,
                  uint256 sell, uint256 buy, uint256 expiresAt);
    event Closed(State outcome);

    constructor(address taker_, uint256 sell_, uint256 buy_, uint256 lifetime) {
        _onlyDevnet();
        _plainPQ(msg.sender);
        _plainPQ(taker_);
        if (msg.sender == taker_ || lifetime < 4 || lifetime > 1000) revert InvalidTerms();
        maker = msg.sender;
        taker = taker_;
        sell = sell_;
        buy = buy_;
        expiresAt = block.number + lifetime;
        base = new DemoLot(maker, sell, true);
        quote = new DemoLot(taker, buy, false);
        emit Offered(maker, taker, address(base), address(quote), sell, buy, expiresAt);
    }

    function cancel() external {
        if (state != State.Open || msg.sender != maker) revert Denied();
        _plainPQ(maker);
        state = State.Cancelled;
        emit Closed(state);
    }

    /// @dev Taker must supply the exact terms reviewed; neither party deposits funds.
    function fill(address base_, address quote_, uint256 sell_, uint256 buy_) external {
        if (state != State.Open || block.number >= expiresAt || msg.sender != taker) revert Denied();
        if (base_ != address(base) || quote_ != address(quote) || sell_ != sell || buy_ != buy)
            revert InvalidTerms();
        _plainPQ(maker);
        _plainPQ(taker);
        state = State.Filled;
        _leg(base, maker, taker, sell);
        _leg(quote, taker, maker, buy);
        emit Closed(state);
    }

    function _leg(DemoLot token, address from, address to, uint256 amount) private {
        uint256 beforeFrom = token.balanceOf(from);
        uint256 beforeTo = token.balanceOf(to);
        if (token.allowance(from, address(this)) != amount ||
            !token.transferFrom(from, to, amount) ||
            token.balanceOf(from) != beforeFrom - amount ||
            token.balanceOf(to) != beforeTo + amount ||
            token.allowance(from, address(this)) != 0) revert IncorrectSettlement();
    }
}
