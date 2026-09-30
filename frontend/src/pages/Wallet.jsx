import { useEffect, useState } from 'react'
import { getMyWallet } from '../services/walletService.js'

const TYPE_LABELS = {
  credit: 'Refund credit',
  debit: 'Payment debit',
}

function formatEgp(amount) {
  const formatted = Number(amount).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
  return `${formatted} EGP`
}

function formatDate(iso) {
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  })
}

function Wallet() {
  const [status, setStatus] = useState('loading')
  const [wallet, setWallet] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false

    getMyWallet()
      .then((data) => {
        if (!cancelled) {
          setWallet(data)
          setStatus('ready')
        }
      })
      .catch((requestError) => {
        if (!cancelled) {
          setError(
            requestError.response?.data?.message ||
              'Your wallet could not be loaded.'
          )
          setStatus('error')
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div>
      <div className="page-heading wallet-heading">
        <div>
          <p className="eyebrow">ADVISING STUDENT</p>
          <h1>Wallet</h1>
          <p className="page-description">
            Your current balance and wallet transaction history.
          </p>
        </div>

        {status === 'ready' && (
          <div className="wallet-balance">
            <span>Current balance</span>
            <strong>{formatEgp(wallet.balance)}</strong>
          </div>
        )}
      </div>

      <section className="wallet-panel">
        {status === 'loading' && (
          <p className="wallet-message" role="status">
            Loading your wallet...
          </p>
        )}

        {status === 'error' && (
          <p className="wallet-message wallet-error" role="alert">
            {error}
          </p>
        )}

        {status === 'ready' && wallet.transactions.length === 0 && (
          <p className="wallet-message">You have no wallet transactions.</p>
        )}

        {status === 'ready' && wallet.transactions.length > 0 && (
          <div className="wallet-table-wrap">
            <table className="wallet-table">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Type</th>
                  <th scope="col">Description</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Balance after</th>
                </tr>
              </thead>
              <tbody>
                {wallet.transactions.map((transaction) => (
                  <tr key={transaction.id}>
                    <td>{formatDate(transaction.date)}</td>
                    <td>
                      <span className={`wallet-type ${transaction.type}`}>
                        {TYPE_LABELS[transaction.type] || transaction.type}
                      </span>
                    </td>
                    <td>{transaction.description}</td>
                    <td>{formatEgp(transaction.amount)}</td>
                    <td>{formatEgp(transaction.balanceAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

export default Wallet
