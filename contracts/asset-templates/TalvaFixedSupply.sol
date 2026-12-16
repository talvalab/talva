// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

/// @notice Immutable, transparent ERC-20 asset template for the private TALVA devnet.
/// @dev No issuer permissions, proxy, bridge, backing, redemption or confidential state.
contract TalvaFixedSupply {
    string public name;
    string public symbol;
    uint8 public immutable decimals;
    uint256 public immutable totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    error InvalidConfiguration();
    error UnrecognizedAccount();
    error InsufficientBalance();
    error InsufficientAllowance();

    constructor(string memory name_, string memory symbol_, uint8 decimals_, uint128 supply_, address recipient_) {
        bytes memory label = bytes(name_);
        bytes memory ticker = bytes(symbol_);
        if (block.chainid != 771811 || label.length == 0 || label.length > 64 ||
            ticker.length < 2 || ticker.length > 10 || decimals_ > 18 || supply_ == 0 ||
            label[0] == 0x20 || label[label.length-1] == 0x20) revert InvalidConfiguration();
        for (uint256 i; i < label.length; ++i) {
            if (uint8(label[i]) < 0x20 || uint8(label[i]) > 0x7e) revert InvalidConfiguration();
        }
        for (uint256 i; i < ticker.length; ++i) {
            uint8 ch = uint8(ticker[i]);
            if (!(ch >= 65 && ch <= 90) && !(i > 0 && ch >= 48 && ch <= 57)) revert InvalidConfiguration();
        }
        if (!_registered(msg.sender) || !_registered(recipient_)) revert UnrecognizedAccount();
        name = name_;
        symbol = symbol_;
        decimals = decimals_;
        totalSupply = supply_;
        balanceOf[recipient_] = supply_;
        emit Transfer(address(0), recipient_, supply_);
    }

    function _registered(address account) private view returns (bool) {
        if (account == address(0)) return false;
        (bool ok, bytes memory out) = address(0x101).staticcall{gas: 30_000}(
            abi.encodeWithSignature("isPQAccount(address)", account));
        return ok && out.length == 32 && abi.decode(out, (uint256)) == 1;
    }

    function _recognized(address account) private view returns (bool) {
        return account.code.length != 0 || _registered(account);
    }

    function _move(address from, address to, uint256 value) private {
        if (!_recognized(from) || !_recognized(to)) revert UnrecognizedAccount();
        if (balanceOf[from] < value) revert InsufficientBalance();
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _move(msg.sender, to, value);
        return true;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        if (!_recognized(msg.sender) || (value != 0 && !_recognized(spender))) revert UnrecognizedAccount();
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        if (!_recognized(msg.sender)) revert UnrecognizedAccount();
        uint256 remaining = allowance[from][msg.sender];
        if (remaining < value) revert InsufficientAllowance();
        if (remaining != type(uint256).max) allowance[from][msg.sender] = remaining - value;
        _move(from, to, value);
        return true;
    }
}
