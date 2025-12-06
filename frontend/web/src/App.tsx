import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface BioMetricData {
  id: string;
  name: string;
  biometricType: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
  encryptedValueHandle?: string;
}

interface OperationRecord {
  id: number;
  type: string;
  timestamp: number;
  dataId: string;
  status: string;
  details: string;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [biometricList, setBiometricList] = useState<BioMetricData[]>([]);
  const [filteredList, setFilteredList] = useState<BioMetricData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingData, setCreatingData] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newData, setNewData] = useState({ 
    name: "", 
    biometricType: "fingerprint", 
    value: "", 
    description: "" 
  });
  const [selectedData, setSelectedData] = useState<BioMetricData | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [operationHistory, setOperationHistory] = useState<OperationRecord[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    verified: 0,
    encrypted: 0,
    averageValue: 0
  });
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [contractAddress, setContractAddress] = useState("");

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized) return;
      if (fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
        addOperationRecord("FHEVM Initialized", "success", "System initialization complete");
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      if (!isConnected) {
        setLoading(false);
        return;
      }
      
      try {
        await loadData();
        const contract = await getContractReadOnly();
        if (contract) setContractAddress(await contract.getAddress());
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  useEffect(() => {
    const filtered = biometricList.filter(item =>
      item.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.biometricType.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.description.toLowerCase().includes(searchTerm.toLowerCase())
    );
    setFilteredList(filtered);
  }, [searchTerm, biometricList]);

  useEffect(() => {
    if (biometricList.length > 0) {
      const verified = biometricList.filter(item => item.isVerified).length;
      const totalValue = biometricList.reduce((sum, item) => sum + item.publicValue1, 0);
      setStats({
        total: biometricList.length,
        verified,
        encrypted: biometricList.length - verified,
        averageValue: biometricList.length > 0 ? totalValue / biometricList.length : 0
      });
    }
  }, [biometricList]);

  const loadData = async () => {
    if (!isConnected) return;
    
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const businessIds = await contract.getAllBusinessIds();
      const dataList: BioMetricData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          dataList.push({
            id: businessId,
            name: businessData.name,
            biometricType: "biometric",
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      
      setBiometricList(dataList);
      addOperationRecord("Data Loaded", "success", `Loaded ${dataList.length} records`);
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load data" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const addOperationRecord = (type: string, status: string, details: string) => {
    const newRecord: OperationRecord = {
      id: Date.now(),
      type,
      timestamp: Date.now(),
      dataId: selectedData?.id || "system",
      status,
      details
    };
    setOperationHistory(prev => [newRecord, ...prev.slice(0, 9)]);
  };

  const createData = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setCreatingData(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting biometric data..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract");
      
      const intValue = parseInt(newData.value) || 0;
      const businessId = `bio-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, intValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        Math.floor(Math.random() * 100),
        1,
        newData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for confirmation..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Data encrypted successfully!" });
      addOperationRecord("Data Created", "success", `Created: ${newData.name}`);
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
      setShowCreateModal(false);
      setNewData({ name: "", biometricType: "fingerprint", value: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Creation failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      addOperationRecord("Data Creation", "error", errorMessage);
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingData(false); 
    }
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        addOperationRecord("Data Verification", "success", "Already verified on-chain");
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      await loadData();
      addOperationRecord("Data Decrypted", "success", `Decrypted value: ${clearValue}`);
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadData();
        return null;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed: " + (e.message || "Unknown error") 
      });
      addOperationRecord("Data Decryption", "error", "Decryption failed");
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const handleDecrypt = async (data: BioMetricData) => {
    const decrypted = await decryptData(data.id);
    if (decrypted !== null) {
      setSelectedData({...data, decryptedValue: decrypted, isVerified: true});
    }
  };

  const handleCheckAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      if (isAvailable) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "FHE System Available" 
        });
        addOperationRecord("System Check", "success", "FHE system is operational");
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (e) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Availability check failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const renderStatsPanel = () => {
    return (
      <div className="stats-panel">
        <div className="stat-card">
          <div className="stat-icon">🔐</div>
          <div className="stat-info">
            <div className="stat-value">{stats.total}</div>
            <div className="stat-label">Total Records</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">✅</div>
          <div className="stat-info">
            <div className="stat-value">{stats.verified}</div>
            <div className="stat-label">Verified</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">🔒</div>
          <div className="stat-info">
            <div className="stat-value">{stats.encrypted}</div>
            <div className="stat-label">Encrypted</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">📊</div>
          <div className="stat-info">
            <div className="stat-value">{stats.averageValue.toFixed(1)}</div>
            <div className="stat-label">Avg Value</div>
          </div>
        </div>
      </div>
    );
  };

  const renderFlowChart = () => {
    return (
      <div className="flow-chart">
        <div className="flow-step">
          <div className="step-number">1</div>
          <div className="step-content">
            <h4>Biometric Input</h4>
            <p>Raw biometric data captured</p>
          </div>
        </div>
        <div className="flow-connector">→</div>
        <div className="flow-step">
          <div className="step-number">2</div>
          <div className="step-content">
            <h4>FHE Encryption</h4>
            <p>Data encrypted using Zama FHE</p>
          </div>
        </div>
        <div className="flow-connector">→</div>
        <div className="flow-step">
          <div className="step-number">3</div>
          <div className="step-content">
            <h4>On-chain Storage</h4>
            <p>Encrypted data stored securely</p>
          </div>
        </div>
        <div className="flow-connector">→</div>
        <div className="flow-step">
          <div className="step-number">4</div>
          <div className="step-content">
            <h4>Zero-knowledge Verification</h4>
            <p>Proof validation without revealing data</p>
          </div>
        </div>
      </div>
    );
  };

  const renderChart = () => {
    const data = biometricList.slice(0, 5);
    const maxValue = Math.max(...data.map(d => d.publicValue1), 1);
    
    return (
      <div className="chart-container">
        <h3>Biometric Value Distribution</h3>
        <div className="chart-bars">
          {data.map((item, index) => (
            <div key={index} className="chart-bar-wrapper">
              <div className="chart-label">{item.name.substring(0, 10)}...</div>
              <div className="chart-bar">
                <div 
                  className="bar-fill" 
                  style={{ height: `${(item.publicValue1 / maxValue) * 100}%` }}
                />
              </div>
              <div className="chart-value">{item.publicValue1}</div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  if (!isConnected) {
    return (
      <div className="app-container">
        <header className="app-header">
          <div className="logo">
            <h1>BioMetricSeal 🔐</h1>
            <p>FHE-Powered Biometric Protection</p>
          </div>
          <div className="header-actions">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </header>
        
        <div className="connection-prompt">
          <div className="connection-content">
            <div className="connection-icon">🔐</div>
            <h2>Secure Biometric Data with FHE</h2>
            <p>Connect your wallet to start protecting biometric data with fully homomorphic encryption.</p>
            <div className="connection-steps">
              <div className="step">
                <span>1</span>
                <p>Connect wallet for FHE initialization</p>
              </div>
              <div className="step">
                <span>2</span>
                <p>Encrypt biometric data on-chain</p>
              </div>
              <div className="step">
                <span>3</span>
                <p>Verify without exposing raw data</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isInitialized || fhevmInitializing) {
    return (
      <div className="loading-screen">
        <div className="fhe-spinner"></div>
        <p>Initializing FHE Encryption System...</p>
        <p className="loading-note">Preparing secure environment</p>
      </div>
    );
  }

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading encrypted biometric system...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>BioMetricSeal 🔐</h1>
          <p>FHE-Protected Biometric Verification</p>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={handleCheckAvailability} 
            className="check-btn"
          >
            Check FHE Status
          </button>
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-btn"
          >
            + New Biometric
          </button>
          <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
        </div>
      </header>
      
      <div className="main-content">
        <div className="left-panel">
          <div className="panel-section">
            <h2>FHE Encryption Flow</h2>
            {renderFlowChart()}
          </div>
          
          <div className="panel-section">
            <h2>Statistics</h2>
            {renderStatsPanel()}
          </div>
          
          <div className="panel-section">
            <h2>Operation History</h2>
            <div className="history-list">
              {operationHistory.length === 0 ? (
                <div className="empty-history">No operations recorded</div>
              ) : (
                operationHistory.map(record => (
                  <div key={record.id} className="history-item">
                    <div className="history-time">{new Date(record.timestamp).toLocaleTimeString()}</div>
                    <div className="history-type">{record.type}</div>
                    <div className={`history-status ${record.status}`}>{record.status}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
        
        <div className="center-panel">
          <div className="panel-section">
            <div className="section-header">
              <h2>Biometric Data</h2>
              <div className="search-box">
                <input
                  type="text"
                  placeholder="Search biometric records..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="search-input"
                />
                <button onClick={loadData} disabled={isRefreshing} className="refresh-btn">
                  {isRefreshing ? "⟳" : "↻"}
                </button>
              </div>
            </div>
            
            <div className="data-list">
              {filteredList.length === 0 ? (
                <div className="empty-list">
                  <p>No biometric data found</p>
                  <button 
                    className="create-btn" 
                    onClick={() => setShowCreateModal(true)}
                  >
                    Create First Record
                  </button>
                </div>
              ) : (
                filteredList.map((item, index) => (
                  <div 
                    key={index}
                    className={`data-item ${selectedData?.id === item.id ? "selected" : ""} ${item.isVerified ? "verified" : ""}`}
                    onClick={() => setSelectedData(item)}
                  >
                    <div className="data-header">
                      <span className="data-name">{item.name}</span>
                      <span className={`data-status ${item.isVerified ? "verified" : "encrypted"}`}>
                        {item.isVerified ? "✅ Verified" : "🔒 Encrypted"}
                      </span>
                    </div>
                    <div className="data-description">{item.description}</div>
                    <div className="data-footer">
                      <span className="data-creator">{item.creator.substring(0, 8)}...</span>
                      <span className="data-time">{new Date(item.timestamp * 1000).toLocaleDateString()}</span>
                      <span className="data-value">Value: {item.publicValue1}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
          
          <div className="panel-section">
            <h2>Data Visualization</h2>
            {renderChart()}
          </div>
        </div>
        
        <div className="right-panel">
          {selectedData ? (
            <div className="detail-panel">
              <h3>Biometric Details</h3>
              <div className="detail-content">
                <div className="detail-row">
                  <span className="detail-label">Name:</span>
                  <span className="detail-value">{selectedData.name}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Creator:</span>
                  <span className="detail-value">{selectedData.creator}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Created:</span>
                  <span className="detail-value">{new Date(selectedData.timestamp * 1000).toLocaleString()}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Public Value:</span>
                  <span className="detail-value">{selectedData.publicValue1}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Description:</span>
                  <span className="detail-value">{selectedData.description}</span>
                </div>
                
                <div className="detail-section">
                  <h4>Encrypted Data</h4>
                  <div className="encryption-status">
                    <span className="status-label">Status:</span>
                    <span className={`status-value ${selectedData.isVerified ? "verified" : "encrypted"}`}>
                      {selectedData.isVerified ? "✅ On-chain Verified" : "🔒 FHE Encrypted"}
                    </span>
                  </div>
                  
                  {selectedData.isVerified ? (
                    <div className="decrypted-value">
                      <span className="value-label">Decrypted Value:</span>
                      <span className="value-number">{selectedData.decryptedValue}</span>
                    </div>
                  ) : (
                    <div className="encrypted-info">
                      <p>Biometric data is encrypted using FHE. Click verify to decrypt and verify on-chain.</p>
                    </div>
                  )}
                  
                  <button 
                    className={`decrypt-btn ${selectedData.isVerified ? "verified" : ""}`}
                    onClick={() => handleDecrypt(selectedData)}
                    disabled={isDecrypting || fheIsDecrypting}
                  >
                    {isDecrypting || fheIsDecrypting ? "Processing..." : 
                     selectedData.isVerified ? "✅ Verified" : "🔓 Verify Decryption"}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="detail-panel empty">
              <h3>Select a Record</h3>
              <p>Select a biometric record from the list to view details and verify data.</p>
              <div className="detail-info">
                <div className="info-item">
                  <div className="info-icon">🔐</div>
                  <div className="info-text">Data encrypted with FHE</div>
                </div>
                <div className="info-item">
                  <div className="info-icon">✅</div>
                  <div className="info-text">Zero-knowledge verification</div>
                </div>
                <div className="info-item">
                  <div className="info-icon">🔍</div>
                  <div className="info-text">Select to view details</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>New Biometric Data</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE Encryption Notice</strong>
                <p>Biometric value will be encrypted using Zama FHE (Integer only)</p>
              </div>
              
              <div className="form-group">
                <label>Biometric Name *</label>
                <input 
                  type="text" 
                  value={newData.name} 
                  onChange={(e) => setNewData({...newData, name: e.target.value})} 
                  placeholder="Enter biometric name..." 
                />
              </div>
              
              <div className="form-group">
                <label>Biometric Type</label>
                <select 
                  value={newData.biometricType} 
                  onChange={(e) => setNewData({...newData, biometricType: e.target.value})}
                >
                  <option value="fingerprint">Fingerprint</option>
                  <option value="facial">Facial Recognition</option>
                  <option value="iris">Iris Scan</option>
                  <option value="voice">Voice Pattern</option>
                </select>
              </div>
              
              <div className="form-group">
                <label>Biometric Value (Integer) *</label>
                <input 
                  type="number" 
                  value={newData.value} 
                  onChange={(e) => setNewData({...newData, value: e.target.value})} 
                  placeholder="Enter integer value..." 
                  min="0"
                />
                <div className="data-type-label">FHE Encrypted Integer</div>
              </div>
              
              <div className="form-group">
                <label>Description</label>
                <textarea 
                  value={newData.description} 
                  onChange={(e) => setNewData({...newData, description: e.target.value})} 
                  placeholder="Describe this biometric data..." 
                />
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createData} 
                disabled={creatingData || isEncrypting || !newData.name || !newData.value} 
                className="submit-btn"
              >
                {creatingData || isEncrypting ? "Encrypting..." : "Encrypt & Store"}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;