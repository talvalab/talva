// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import "./TestAsset.sol";

/// @notice Isolated constant-product devnet pool. Non-transferable LP shares.
contract TalvaSwap is TestAsset {
    uint256 public constant MAX_RESERVE = type(uint112).max;
    address public immutable seeder;
    uint256 public nativeReserve;
    uint256 public tokenReserve;
    uint256 public totalShares;
    mapping(address => uint256) public shares;

    error Empty();
    error Deadline();
    error Bounds();
    error SeederOnly();
    event Liquidity(address indexed account, bool added, uint256 nativeAmount, uint256 tokenAmount, uint256 units);
    event Swapped(address indexed trader, bool nativeIn, uint256 input, uint256 output);

    constructor(address asset) TestAsset(asset) {
        seeder = msg.sender;
    }

    modifier live(uint256 deadline) {
        _plainPQ(msg.sender);
        if (block.number > deadline) revert Deadline();
        _;
    }

    /// @dev The seeder sets the first ratio. Later additions round token cost up and LP shares down.
    function add(uint256 tokenAmount, uint256 minShares, uint256 deadline) external payable live(deadline)
        returns (uint256 units)
    {
        if (msg.value == 0 || tokenAmount == 0 || minShares == 0 ||
            msg.value > MAX_RESERVE - nativeReserve || tokenAmount > MAX_RESERVE - tokenReserve) revert Bounds();
        if (totalShares == 0) {
            if (msg.sender != seeder) revert SeederOnly();
            units = msg.value;
        } else {
            if (tokenAmount != (msg.value * tokenReserve + nativeReserve - 1) / nativeReserve) revert Bounds();
            units = msg.value * totalShares / nativeReserve;
        }
        if (units < minShares || units > MAX_RESERVE - totalShares) revert Bounds();
        _collect(tokenAmount);
        nativeReserve += msg.value;
        tokenReserve += tokenAmount;
        shares[msg.sender] += units;
        totalShares += units;
        emit Liquidity(msg.sender, true, msg.value, tokenAmount, units);
    }

    function remove(uint256 units, uint256 minNative, uint256 minTokens, uint256 deadline)
        external live(deadline) returns (uint256 nativeAmount, uint256 tokenAmount)
    {
        if (units == 0 || units > shares[msg.sender] || minNative == 0 || minTokens == 0) revert Bounds();
        nativeAmount = units * nativeReserve / totalShares;
        tokenAmount = units * tokenReserve / totalShares;
        if (nativeAmount < minNative || tokenAmount < minTokens) revert Bounds();
        shares[msg.sender] -= units;
        totalShares -= units;
        nativeReserve -= nativeAmount;
        tokenReserve -= tokenAmount;
        _deliver(msg.sender, tokenAmount);
        _pay(msg.sender, nativeAmount);
        emit Liquidity(msg.sender, false, nativeAmount, tokenAmount, units);
    }

    /// @dev Fee of 30 bps stays in the pool. uint112 reserve bounds keep products below 2^238.
    function quote(bool nativeIn, uint256 input) public view returns (uint256 output) {
        if (totalShares == 0) revert Empty();
        (uint256 x, uint256 y) = nativeIn ? (nativeReserve, tokenReserve) : (tokenReserve, nativeReserve);
        if (input == 0 || input > MAX_RESERVE - x) revert Bounds();
        uint256 weighted = input * 9970;
        output = weighted * y / (x * 10000 + weighted);
    }

    function swap(bool nativeIn, uint256 input, uint256 minOut, uint256 deadline)
        external payable live(deadline) returns (uint256 output)
    {
        if (msg.value != (nativeIn ? input : 0) || minOut == 0) revert Bounds();
        output = quote(nativeIn, input);
        if (output < minOut) revert Bounds();
        if (nativeIn) {
            nativeReserve += input;
            tokenReserve -= output;
            _deliver(msg.sender, output);
        } else {
            _collect(input);
            tokenReserve += input;
            nativeReserve -= output;
            _pay(msg.sender, output);
        }
        emit Swapped(msg.sender, nativeIn, input, output);
    }
}
