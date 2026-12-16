// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

/// @notice Development only. No backing, redemption, price promise, proxy or external issuer.
contract TalvaTestUSD {
    string public constant name = "Talva Test USD";
    string public constant symbol = "TTUSD";
    uint8 public constant decimals = 6;
    uint256 public constant CAP = 1_000_000_000 * 1e6;
    bytes32 public immutable genesis;
    bytes32 public immutable metadataHash;
    address[3] public governors;
    uint256 public issuerNonce;
    uint256 public totalSupply;
    bool public paused;
    bool public allowlistRequired;
    mapping(address => bool) public frozen;
    mapping(address => bool) public allowed;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    enum Action { Mint, Pause, Freeze, RequireAllowlist, Allow, Rotate }
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed holder, address indexed spender, uint256 value);
    event Governed(uint256 indexed nonce, Action indexed action, address indexed target,
                   uint256 value, bytes32 digest, uint8 first, uint8 second);
    event SponsorCharge(address indexed payer, address indexed sponsor, uint256 charge);
    event IssuerSet(uint8 indexed slot, address indexed governor);
    error Denied();
    error Invalid();
    error NotEnough();
    error NotRegistered();

    constructor(bytes32 genesis_, bytes32 metadataHash_, address[3] memory authorities) {
        if (block.chainid != 771811 || genesis_ == 0 || metadataHash_ == 0) revert Invalid();
        _registered(msg.sender);
        genesis = genesis_;
        metadataHash = metadataHash_;
        for (uint8 i; i < 3; ++i) _rotate(i, authorities[i]);
    }

    // No valid account-registry precompile => no creation, transfers or governance.
    function _registered(address account) private view {
        if (account == address(0)) revert NotRegistered();
        (bool ok, bytes memory out) = address(0x101).staticcall{gas: 30_000}(
            abi.encodeWithSignature("isPQAccount(address)", account));
        if (!ok || out.length != 32 || !abi.decode(out,(bool))) revert NotRegistered();
    }

    function _rotate(uint8 slot, address next) private {
        _registered(next);
        for (uint8 j; j < 3; ++j) if (governors[j] == next) revert Invalid();
        governors[slot] = next;
        emit IssuerSet(slot, next);
    }

    function _verify(address signer, bytes32 digest, bytes calldata sig) private view {
        if (sig.length != 3309) revert Denied();
        _registered(signer);
        (bool ok, bytes memory out) = address(0x102).staticcall{gas: 1_000_000}(
            abi.encodePacked(signer, digest, sig));
        if (!ok || out.length != 32 || !abi.decode(out,(bool))) revert Denied();
    }

    /// @dev Each signer signs exactly TALVA/issuer/v1 || 00 || digest, pure ML-DSA-65.
    function actionDigest(Action action, address target, uint256 value, uint64 expiry)
        public view returns (bytes32)
    {
        return sha256(abi.encode("talva-devnet-1", block.chainid, genesis, address(this),
              metadataHash, governors, issuerNonce, action, target, value, expiry));
    }

    function govern(Action action, address target, uint256 value, uint64 expiry,
                    uint8 first, uint8 second, bytes calldata sigA, bytes calldata sigB) external {
        if (block.number > expiry || expiry > block.number + 1000 || first >= second || second >= 3)
            revert Denied();
        _registered(msg.sender);
        bytes32 digest = actionDigest(action, target, value, expiry);
        _verify(governors[first], digest, sigA);
        _verify(governors[second], digest, sigB);
        emit Governed(issuerNonce++, action, target, value, digest, first, second);
        if (action == Action.Mint) {
            _eligible(target);
            if (value == 0 || value > CAP - totalSupply) revert Invalid();
            totalSupply += value;
            balanceOf[target] += value;
            emit Transfer(address(0), target, value);
        } else if (action == Action.Rotate) {
            if (value >= 3) revert Invalid();
            _rotate(uint8(value), target);
        } else {
            if (value > 1) revert Invalid();
            if (action == Action.Pause || action == Action.RequireAllowlist) {
                if (target != address(0)) revert Invalid();
                if (action == Action.Pause) paused = value == 1;
                else allowlistRequired = value == 1;
            } else {
                _registered(target);
                if (action == Action.Freeze) frozen[target] = value == 1;
                else allowed[target] = value == 1;
            }
        }
    }

    function _eligible(address account) private view {
        _registered(account);
        if (paused || frozen[account] || (allowlistRequired && !allowed[account])) revert Denied();
    }

    function _move(address from, address to, uint256 value) private {
        _eligible(from);
        _eligible(to);
        if (balanceOf[from] < value) revert NotEnough();
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _move(msg.sender, to, value);
        return true;
    }

    function burn(uint256 value) external {
        _eligible(msg.sender);
        if (value == 0 || balanceOf[msg.sender] < value) revert NotEnough();
        balanceOf[msg.sender] -= value;
        totalSupply -= value;
        emit Transfer(msg.sender, address(0), value);
    }

    function approve(address spender, uint256 value) external returns (bool) {
        if (value == 0) {
            // A paused or frozen holder can still revoke prior authority.
            _registered(msg.sender);
        } else {
            _eligible(msg.sender);
            _eligible(spender);
            if (value > CAP || allowance[msg.sender][spender] != 0) revert Invalid();
        }
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address owner, address to, uint256 value) external returns (bool) {
        _eligible(msg.sender);
        uint256 limit = allowance[owner][msg.sender];
        if (value > limit) revert NotEnough();
        allowance[owner][msg.sender] = limit - value;
        _move(owner, to, value);
        emit Approval(owner, msg.sender, limit - value);
        return true;
    }

    /// @notice Only use with an authenticated matching fee quote. Calling directly is a
    /// normal two-leg token payment; this contract cannot pay the protocol's TLV fee.
    function sponsoredTransfer(address to, uint256 value, address sponsor, uint256 charge)
        external returns (bool)
    {
        if (value == 0 || charge == 0 || sponsor == msg.sender || sponsor == to ||
            to == msg.sender) revert Invalid();
        _move(msg.sender, to, value);
        _move(msg.sender, sponsor, charge);
        emit SponsorCharge(msg.sender, sponsor, charge);
        return true;
    }
}
