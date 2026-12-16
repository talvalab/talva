// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

/// @notice Public, valueless item ownership and scoped use on the TALVA devnet.
/// @dev Not ERC-721. No generic approvals, custody, royalties, proxy or private state.
contract TalvaPass {
    uint256 public constant MAX_ITEMS = 256;
    uint256 public constant MAX_GRANT_BLOCKS = 86_400;
    address public immutable issuer;
    uint256 public totalSupply;

    struct Grant {
        address user;
        uint64 validThroughHeight;
        bytes32 appScope;
        bytes32 action;
    }

    mapping(uint256 => address) private owners;
    mapping(address => uint256) private balances;
    mapping(uint256 => bytes32) private digests;
    mapping(bytes32 => bool) private minted;
    mapping(uint256 => Grant) private grants;

    error WrongNetwork();
    error NotRegistered();
    error Unauthorized();
    error UnknownItem();
    error InvalidItem();
    error InvalidGrant();
    error InactiveGrant();
    error InvalidChallenge();

    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    event ItemMinted(uint256 indexed tokenId, bytes32 indexed itemDigest);
    event UseGranted(uint256 indexed tokenId, address indexed user, bytes32 indexed appScope,
        bytes32 action, uint64 validThroughHeight);
    event UseRevoked(uint256 indexed tokenId, address indexed previousUser);
    event UseExercised(uint256 indexed tokenId, address indexed user, bytes32 indexed appScope,
        bytes32 action, bytes32 challenge);

    constructor() {
        if (block.chainid != 771811) revert WrongNetwork();
        if (!_registered(msg.sender)) revert NotRegistered();
        issuer = msg.sender;
    }

    function _registered(address account) private view returns (bool) {
        if (account == address(0)) return false;
        (bool ok, bytes memory out) = address(0x101).staticcall{gas: 30_000}(
            abi.encodeWithSignature("isPQAccount(address)", account));
        return ok && out.length == 32 && abi.decode(out, (uint256)) == 1;
    }

    function ownerOf(uint256 tokenId) public view returns (address owner) {
        owner = owners[tokenId];
        if (owner == address(0)) revert UnknownItem();
    }

    function balanceOf(address account) external view returns (uint256) {
        return balances[account];
    }

    function itemDigestOf(uint256 tokenId) external view returns (bytes32) {
        ownerOf(tokenId);
        return digests[tokenId];
    }

    function mint(address recipient, bytes32 itemDigest) external returns (uint256 tokenId) {
        if (msg.sender != issuer) revert Unauthorized();
        if (!_registered(msg.sender) || !_registered(recipient)) revert NotRegistered();
        if (itemDigest == bytes32(0) || minted[itemDigest] || totalSupply == MAX_ITEMS) revert InvalidItem();
        tokenId = ++totalSupply;
        owners[tokenId] = recipient;
        balances[recipient]++;
        digests[tokenId] = itemDigest;
        minted[itemDigest] = true;
        emit Transfer(address(0), recipient, tokenId);
        emit ItemMinted(tokenId, itemDigest);
    }

    function _requireOwner(uint256 tokenId) private view {
        if (ownerOf(tokenId) != msg.sender) revert Unauthorized();
        if (!_registered(msg.sender)) revert NotRegistered();
    }

    function _clearGrant(uint256 tokenId) private {
        address oldUser = grants[tokenId].user;
        if (oldUser != address(0)) {
            delete grants[tokenId];
            emit UseRevoked(tokenId, oldUser);
        }
    }

    function transfer(address recipient, uint256 tokenId) external {
        _requireOwner(tokenId);
        if (recipient == msg.sender) revert InvalidItem();
        if (!_registered(recipient)) revert NotRegistered();
        _clearGrant(tokenId);
        owners[tokenId] = recipient;
        balances[msg.sender]--;
        balances[recipient]++;
        emit Transfer(msg.sender, recipient, tokenId);
    }

    function grantUse(uint256 tokenId, address user, bytes32 appScope, bytes32 action,
        uint64 validThroughHeight) external {
        _requireOwner(tokenId);
        if (user == msg.sender || appScope == bytes32(0) || action == bytes32(0) ||
            uint256(validThroughHeight) <= block.number ||
            uint256(validThroughHeight) - block.number > MAX_GRANT_BLOCKS) revert InvalidGrant();
        if (!_registered(user)) revert NotRegistered();
        _clearGrant(tokenId);
        grants[tokenId] = Grant(user, validThroughHeight, appScope, action);
        emit UseGranted(tokenId, user, appScope, action, validThroughHeight);
    }

    function revokeUse(uint256 tokenId) external {
        _requireOwner(tokenId);
        _clearGrant(tokenId);
    }

    /// @dev Returns the recorded grant even when expired; use canUse to check activity.
    function useGrant(uint256 tokenId) external view returns (address user, bytes32 appScope, bytes32 action,
        uint64 validThroughHeight) {
        ownerOf(tokenId);
        Grant storage g = grants[tokenId];
        return (g.user, g.appScope, g.action, g.validThroughHeight);
    }

    function canUse(uint256 tokenId, address user, bytes32 appScope, bytes32 action) public view returns (bool) {
        Grant storage g = grants[tokenId];
        return g.user != address(0) && user == g.user && appScope == g.appScope && action == g.action &&
            block.number <= g.validThroughHeight && _registered(user) && _registered(owners[tokenId]);
    }

    /// @notice Authenticate the guest and scope at an actual ledger height.
    /// @dev A challenge is application data: the app must issue, check and consume its own unique challenge.
    function exerciseUse(uint256 tokenId, bytes32 appScope, bytes32 action, bytes32 challenge) external {
        if (challenge == bytes32(0)) revert InvalidChallenge();
        if (!canUse(tokenId, msg.sender, appScope, action)) revert InactiveGrant();
        emit UseExercised(tokenId, msg.sender, appScope, action, challenge);
    }
}
