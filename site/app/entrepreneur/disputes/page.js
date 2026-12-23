"use client"

import React, { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useDispatch, useSelector } from "react-redux"
import { getShopsByOwner } from "../../../lib/productApi"
import { set_entrepreneur_shop_details } from "../../../redux/entrepreneur/entrepreneur_shop"
import { useActivityLiveTick } from "../../../lib/useActivityLiveTick"
import EntrepreneurLoadingBackdrop from "../../../components/entrepreneur/EntrepreneurLoadingBackdrop"
import EntrepreneurSelect from "../../../components/entrepreneur/EntrepreneurSelect"
import "./styles/s.css"
import "./styles/xxl.css"

const TABS = [
  { id: "my-tasks", label: "My Tasks" },
  { id: "in-review", label: "In Review" },
  { id: "in-progress", label: "In Progress" },
  { id: "done", label: "Done" },
]

function shopRowId(s) {
  return s?.id ?? s?.shop_id ?? s?.shopId
}

function formatMoney(n) {
  const num = Number(n)
  if (Number.isNaN(num)) return "—"
  const formatted = new Intl.NumberFormat(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(num)
  return `₦${formatted}`
}

function formatCreated(iso) {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d)
}

function statusKey(status) {
  return String(status ?? "").trim().toLowerCase()
}

function isClosedStatus(status) {
  const v = statusKey(status)
  return (
    v.includes("resolved") ||
    v.includes("closed") ||
    v.includes("won") ||
    v.includes("lost") ||
    v.includes("denied") ||
    v.includes("dismissed") ||
    v.includes("refunded")
  )
}

function disputeTab(status) {
  const v = statusKey(status)
  if (isClosedStatus(v)) return "done"
  if (v.includes("review")) return "in-review"
  if (v.includes("progress") || v.includes("escalat") || v.includes("mediation")) return "in-progress"
  return "my-tasks"
}

function statusLabel(status) {
  const v = statusKey(status)
  if (!v) return "Open"
  if (v === "awaiting_merchant" || v === "awaiting_seller") return "Awaiting seller"
  if (v === "in_review" || v === "under_review") return "In review"
  if (v === "in_progress") return "In progress"
  return v.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
}

function actionRequired(status) {
  const v = statusKey(status)
  if (isClosedStatus(v)) return "None"
  if (v.includes("review")) return "—"
  if (v === "awaiting_merchant" || v === "awaiting_seller" || v === "open" || v === "pending") {
    return "Respond to customer"
  }
  return "Review dispute"
}

function customerName(row) {
  const customer = row?.customer && typeof row.customer === "object" ? row.customer : {}
  const name = [customer.fname, customer.lname].filter(Boolean).join(" ").trim()
  return name || (row?.customer_name ? String(row.customer_name) : "—")
}

function mapDisputeRow(row) {
  const id = String(row?.id ?? "").trim()
  const status = row?.status
  const amount = Number(row?.order?.total_paid ?? row?.order?.amount_paid ?? row?.amount ?? 0)
  return {
    id,
    tab: disputeTab(status),
    disputeId: String(row?.dispute_ref ?? (id ? `DSP-${id}` : "—")),
    customer: customerName(row),
    order: row?.order_id != null ? `#${row.order_id}` : "—",
    reason: String(row?.reason ?? "").trim() || "—",
    amount: Number.isFinite(amount) ? amount : 0,
    status: statusLabel(status),
    actionRequired: actionRequired(status),
    created: row?.created_at ?? null,
  }
}

function statusPillClass(status) {
  const v = String(status ?? "").toLowerCase()
  if (v.includes("resolved") || v.includes("closed") || v === "done") {
    return "disputes-pill disputes-pill--success"
  }
  if (v.includes("review") || v.includes("mediation") || v.includes("awaiting")) {
    return "disputes-pill disputes-pill--warning"
  }
  if (v.includes("open") || v.includes("pending")) {
    return "disputes-pill disputes-pill--info"
  }
  return "disputes-pill disputes-pill--neutral"
}

export default function DisputesPage() {
  const dispatch = useDispatch()
  const entrepreneurId = useSelector((s) => s.entrepreneur_id?.entrepreneur_id)
  const shopFromStore = useSelector((s) => s.entrepreneur_shop?.shop)
  const liveTick = useActivityLiveTick("dispute")

  const [tab, setTab] = useState("my-tasks")
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    if (entrepreneurId == null) {
      setLoading(false)
      setRows([])
      return
    }
    let cancelled = false
    ;(async () => {
      if (liveTick === 0) setLoading(true)
      setError("")
      try {
        const shopsRes = await getShopsByOwner(entrepreneurId)
        if (cancelled) return
        const shopList = Array.isArray(shopsRes?.shops) ? shopsRes.shops : []
        if (!shopList.length) {
          setRows([])
          setError("No shop found. Create a shop first.")
          return
        }
        const preferredId = shopFromStore?.id ?? shopFromStore?.shop_id
        const shopId =
          preferredId != null && shopList.some((s) => String(shopRowId(s)) === String(preferredId))
            ? preferredId
            : shopRowId(shopList[0])
        if (shopId == null) {
          setRows([])
          setError("No shop selected.")
          return
        }
        const selectedShop = shopList.find((s) => String(shopRowId(s)) === String(shopId))
        if (selectedShop) dispatch(set_entrepreneur_shop_details(selectedShop))
        const res = await fetch(`/api/backend/shop/${shopId}/disputes/${entrepreneurId}`, {
          credentials: "include",
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json?.error || "Could not load disputes.")
        if (cancelled) return
        const list = Array.isArray(json?.disputes) ? json.disputes : []
        setRows(list.map(mapDisputeRow).filter((row) => row.id))
      } catch (e) {
        if (!cancelled) {
          setRows([])
          setError(e?.message || "Could not load disputes.")
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [entrepreneurId, shopFromStore?.id, shopFromStore?.shop_id, dispatch, liveTick])

  const filtered = useMemo(() => rows.filter((r) => r.tab === tab), [rows, tab])

  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / perPage))
  const safePage = Math.min(page, totalPages)
  const start = (safePage - 1) * perPage
  const pageRows = filtered.slice(start, start + perPage)
  const showingFrom = total === 0 ? 0 : start + 1
  const showingTo = Math.min(start + perPage, total)

  const onTabChange = (id) => {
    setTab(id)
    setPage(1)
  }

  const onPerPageChange = (e) => {
    setPerPage(Number(e.target.value))
    setPage(1)
  }

  return (
    <>
      {loading ? <EntrepreneurLoadingBackdrop text="Loading disputes..." /> : null}
      <div className="disputes-page">
        <header className="disputes-header" style={{background: "unset"}}>
          <h1 className="disputes-title">Vendor disputes</h1>
          <div className="disputes-header-actions">
            <button type="button" className="disputes-btn disputes-btn--muted">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path
                  d="M4 6h16M7 12h10M10 18h4"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              Filter
            </button>
            <button type="button" className="disputes-btn disputes-btn--primary">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path
                  d="M12 4v12m0 0l-4-4m4 4l4-4M4 20h16"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              Export
            </button>
          </div>
        </header>

        <nav className="disputes-tabs" aria-label="Dispute status">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={t.id === tab ? "disputes-tab disputes-tab--active" : "disputes-tab"}
              onClick={() => onTabChange(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {error ? <p className="disputes-error">{error}</p> : null}

        <div className="disputes-card">
          <div className="disputes-table-wrap">
            <table className="disputes-table">
              <thead>
                <tr>
                  <th>Dispute ID</th>
                  <th>Customer</th>
                  <th>Order</th>
                  <th>Reason</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Action Required</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {!loading && pageRows.length === 0 ? (
                  <tr>
                    <td colSpan={8}>No disputes in this tab.</td>
                  </tr>
                ) : null}
                {!loading && pageRows.map((row) => (
                  <tr key={row.id}>
                    <td className="disputes-td-id">
                      <Link href={`/entrepreneur/disputes/${encodeURIComponent(row.id)}`}>{row.disputeId}</Link>
                    </td>
                    <td className="disputes-td-strong">{row.customer}</td>
                    <td className="disputes-td-order">{row.order}</td>
                    <td className="disputes-td-reason">{row.reason}</td>
                    <td>{formatMoney(row.amount)}</td>
                    <td>
                      <span className={statusPillClass(row.status)}>{row.status}</span>
                    </td>
                    <td className="disputes-td-action">{row.actionRequired}</td>
                    <td className="disputes-td-created">{formatCreated(row.created)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <footer className="disputes-footer">
            <p className="disputes-footer-summary">
              Showing {showingFrom} to {showingTo} of {total} results
            </p>
            <div className="disputes-footer-controls">
              <label className="disputes-per-page">
                <span className="visually-hidden">Rows per page</span>
                <EntrepreneurSelect
                  ariaLabel="Rows per page"
                  placement="top"
                  value={String(perPage)}
                  onChange={onPerPageChange}
                  options={[
                    { value: "10", label: "10 per page" },
                    { value: "25", label: "25 per page" },
                    { value: "50", label: "50 per page" },
                  ]}
                />
              </label>
              <div className="disputes-pager">
                <button
                  type="button"
                  className="disputes-pager-btn"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="disputes-pager-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          </footer>
        </div>
      </div>
    </>
  )
}
