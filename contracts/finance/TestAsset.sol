// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import "../consumer/DevnetAccounts.sol";
import "../asset-templates/TalvaFixedSupply.sol";

/// @dev Only the local fixed-supply template with six decimals and 10^12 base units.
/// Names and tickers live in storage. Clients must ALSO pin the deployment address.
abstract contract TestAsset is DevnetAccounts {
    bytes32 public constant RUNTIME_HASH = 0x6ea44eac0d8304834f61fdacb4a8f8874c5278a82e90d8b3642666da0fc19ac7;
    TalvaFixedSupply public immutable token;
    error UnsupportedToken();
    error ExactApprovalRequired();
    error TokenMoveFailed();

    constructor(address asset) {
        _onlyDevnet();
        _plainPQ(msg.sender);
        if (asset.codehash != RUNTIME_HASH) revert UnsupportedToken();
        token = TalvaFixedSupply(asset);
    }

    function _collect(uint256 amount) internal {
        if (token.allowance(msg.sender, address(this)) != amount) revert ExactApprovalRequired();
        if (!token.transferFrom(msg.sender, address(this), amount)) revert TokenMoveFailed();
    }

    function _deliver(address recipient, uint256 amount) internal {
        _plainPQ(recipient);
        if (!token.transfer(recipient, amount)) revert TokenMoveFailed();
    }
}
