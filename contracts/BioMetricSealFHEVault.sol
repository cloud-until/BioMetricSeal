// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/* ----------------------------------------------------------
   Import ZAMA FHE libraries and configuration
   ---------------------------------------------------------- */
import { FHE, euint32, euint64, externalEuint32, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

/* ----------------------------------------------------------
   BioMetricSealFHEVault
   Fully homomorphic encrypted biometric vault
   ---------------------------------------------------------- */
contract BioMetricSealFHEVault is ZamaEthereumConfig {

    /* ------------------------------------------------------
       Data structure for storing encrypted biometric items
       ------------------------------------------------------ */
    struct EncryptedBioTemplate {
        string label;               // Basic identifier label
        euint64 encryptedScore;     // Encrypted comparison score
        uint256 metaA;              // Public auxiliary value
        uint256 metaB;              // Additional public context
        string notes;               // Optional metadata description
        address owner;              // Data creator
        uint256 createdAt;          // Timestamp of creation
        uint64 revealedScore;       // Clear value revealed after proof
        bool isRevealed;            // Indicates if a reveal proof succeeded
        bool active;                // Active flag
    }

    /* ------------------------------------------------------
       Storage mappings
       ------------------------------------------------------ */
    mapping(bytes32 => EncryptedBioTemplate) private vault;
    bytes32[] private keys;

    /* ------------------------------------------------------
       Events
       ------------------------------------------------------ */
    event TemplateStored(bytes32 indexed key, address indexed user);
    event TemplateRevealed(bytes32 indexed key, uint64 revealedScore);
    event TemplateStatusChanged(bytes32 indexed key, bool active);

    /* ------------------------------------------------------
       Constructor
       ------------------------------------------------------ */
    constructor() ZamaEthereumConfig() {}

    /* ------------------------------------------------------
       Internal helpers
       ------------------------------------------------------ */

    function _exists(bytes32 key) internal view returns (bool) {
        return vault[key].owner != address(0);
    }

    function _validateEncrypted(
        externalEuint64 externalCipher,
        bytes calldata proof
    ) internal view returns (euint64) {
        return FHE.fromExternal(externalCipher, proof);
    }

    /* ------------------------------------------------------
       Create new encrypted biometric entry
       ------------------------------------------------------ */
    function storeEncryptedTemplate(
        bytes32 key,
        string calldata label,
        externalEuint64 encryptedScore,
        bytes calldata inputProof,
        uint256 metaA,
        uint256 metaB,
        string calldata notes
    ) external {
        require(!_exists(key), "Already stored");

        euint64 internalEncrypted = _validateEncrypted(encryptedScore, inputProof);

        vault[key] = EncryptedBioTemplate({
            label: label,
            encryptedScore: internalEncrypted,
            metaA: metaA,
            metaB: metaB,
            notes: notes,
            owner: msg.sender,
            createdAt: block.timestamp,
            revealedScore: 0,
            isRevealed: false,
            active: true
        });

        FHE.allowThis(internalEncrypted);
        FHE.makePubliclyDecryptable(internalEncrypted);

        keys.push(key);

        emit TemplateStored(key, msg.sender);
    }

    /* ------------------------------------------------------
       Verify a reveal proof for the encrypted score
       ------------------------------------------------------ */
    function revealScore(
        bytes32 key,
        bytes calldata abiEncodedClear,
        bytes calldata proof
    ) external {
        require(_exists(key), "Not found");
        require(!vault[key].isRevealed, "Already revealed");
        require(vault[key].active, "Inactive");

        bytes32;
        ciphertexts[0] = FHE.toBytes32(vault[key].encryptedScore);

        FHE.checkSignatures(ciphertexts, abiEncodedClear, proof);

        uint64 decoded = abi.decode(abiEncodedClear, (uint64));

        vault[key].revealedScore = decoded;
        vault[key].isRevealed = true;

        emit TemplateRevealed(key, decoded);
    }

    /* ------------------------------------------------------
       Update activation state
       ------------------------------------------------------ */
    function setActive(bytes32 key, bool newState) external {
        require(_exists(key), "Not found");
        require(msg.sender == vault[key].owner, "Unauthorized");

        vault[key].active = newState;
        emit TemplateStatusChanged(key, newState);
    }

    /* ------------------------------------------------------
       Update metadata
       ------------------------------------------------------ */
    function updateNotes(bytes32 key, string calldata notes) external {
        require(_exists(key), "Not found");
        require(msg.sender == vault[key].owner, "Unauthorized");
        vault[key].notes = notes;
    }

    /* ------------------------------------------------------
       Replace encrypted score with a new ciphertext
       ------------------------------------------------------ */
    function updateEncryptedScore(
        bytes32 key,
        externalEuint64 newEncrypted,
        bytes calldata newProof
    ) external {
        require(_exists(key), "Not found");
        require(msg.sender == vault[key].owner, "Unauthorized");
        require(vault[key].active, "Inactive");

        euint64 validated = _validateEncrypted(newEncrypted, newProof);

        vault[key].encryptedScore = validated;
        vault[key].isRevealed = false;
        vault[key].revealedScore = 0;

        FHE.allowThis(validated);
        FHE.makePubliclyDecryptable(validated);
    }

    /* ------------------------------------------------------
       View encrypted value
       ------------------------------------------------------ */
    function getEncryptedScore(bytes32 key) external view returns (euint64) {
        require(_exists(key), "Not found");
        return vault[key].encryptedScore;
    }

    /* ------------------------------------------------------
       View full template
       ------------------------------------------------------ */
    function getTemplate(bytes32 key)
        external
        view
        returns (
            string memory label,
            uint256 metaA,
            uint256 metaB,
            string memory notes,
            address owner,
            uint256 createdAt,
            uint64 revealedScore,
            bool isRevealed,
            bool active
        )
    {
        require(_exists(key), "Not found");
        EncryptedBioTemplate storage t = vault[key];

        return (
            t.label,
            t.metaA,
            t.metaB,
            t.notes,
            t.owner,
            t.createdAt,
            t.revealedScore,
            t.isRevealed,
            t.active
        );
    }

    /* ------------------------------------------------------
       Return all keys
       ------------------------------------------------------ */
    function getAllKeys() external view returns (bytes32[] memory) {
        return keys;
    }

    /* ------------------------------------------------------
       Utility
       ------------------------------------------------------ */
    function isOperational() external pure returns (bool) {
        return true;
    }
}
