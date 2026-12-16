// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

/// @dev The TALVA development profile's native PQ-identity registry.
abstract contract DevnetAccounts {
    error WrongChain();
    error NotPlainPQAccount(address account);
    error PayoutFailed(address account);

    function _onlyDevnet() internal view {
        if (block.chainid != 771811) revert WrongChain();
    }

    function _plainPQ(address account) internal view {
        if (uint160(account) <= 0xffff || account.code.length != 0) revert NotPlainPQAccount(account);
        (bool ok, bytes memory result) = address(0x101).staticcall{gas: 30_000}(
            abi.encodeWithSignature("isPQAccount(address)", account)
        );
        if (!ok || result.length != 32 || !abi.decode(result, (bool))) revert NotPlainPQAccount(account);
    }

    function _pay(address payee, uint256 amount) internal {
        // Pays only a previously checked plain account, not a user-supplied callback.
        (bool ok,) = payable(payee).call{gas: 0, value: amount}("");
        if (!ok) revert PayoutFailed(payee);
    }
}
