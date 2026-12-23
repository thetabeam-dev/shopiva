"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useParams, usePathname } from "next/navigation"
import { useSelector } from "react-redux"
import { getShopsByOwner } from "../../../../lib/productApi"
import EntrepreneurLoadingBackdrop from "../../../../components/entrepreneur/EntrepreneurLoadingBackdrop"
import "./styles/s.css"
import "./styles/xxl.css"
import Image from "next/image";

const CONDITION_LABELS = {
  not_applicable: "Not applicable",
  as_described: "Item matches listing",
  minor_damage: "Minor damage",
  major_damage: "Major damage",
  wrong_item: "Wrong item received",
  incomplete_item: "Incomplete",
  not_as_described: "Not as described",
  counterfeit: "Counterfeit or fake",
}

function shopRowId(s) {
  return s?.id ?? s?.shop_id ?? s?.shopId
}

function formatAmount(value, currency) {
  const num = Number(value)
  if (Number.isNaN(num)) return "—"
  const cur = String(currency ?? "NGN").trim().toUpperCase() || "NGN"
  if (cur === "NGN") {
    const formatted = new Intl.NumberFormat(undefined, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(num)
    return `₦${formatted}`
  }
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: cur,
  }).format(num)
}

function formatDisputeOpenedAt(raw) {
  if (raw == null || String(raw).trim() === "") return "—"
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return String(raw)
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d)
}

function formatOrderDateOnly(raw) {
  if (raw == null || String(raw).trim() === "") return "—"
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return String(raw)
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(d)
}

function statusLabel(status) {
  const v = String(status ?? "").trim().toLowerCase()
  if (!v) return "Open"
  if (v === "awaiting_merchant" || v === "awaiting_seller") return "Awaiting seller"
  if (v === "in_review" || v === "under_review") return "In review"
  return v.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
}

function isClosedStatus(status) {
  const v = String(status ?? "").toLowerCase()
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

function mediaUrl(raw) {
  const value = String(raw ?? "").trim()
  if (!value) return ""
  if (/^https?:\/\//i.test(value) || value.startsWith("data:")) return value
  return `https://cdn.deedyte.com/${value.replace(/^\//, "")}`
}

function mapDisputeDetail(row) {
  const meta = row?.metadata && typeof row.metadata === "object" ? row.metadata : {}
  const customer = row?.customer && typeof row.customer === "object" ? row.customer : {}
  const customerName = [customer.fname, customer.lname].filter(Boolean).join(" ").trim() || "—"
  const items = Array.isArray(row?.order_items) ? row.order_items : []
  const evidenceSource = Array.isArray(meta.evidence_attachments)
    ? meta.evidence_attachments
    : Array.isArray(meta.evidence)
      ? meta.evidence
      : []
  const amount = Number(row?.order?.total_paid ?? row?.order?.amount_paid ?? 0)
  const conditionKey = String(meta.item_condition ?? "").trim()
  return {
    title: String(row?.reason ?? "").trim() || "Dispute",
    amountValue: Number.isFinite(amount) ? amount : 0,
    amountCurrency: String(row?.order?.currency ?? "NGN"),
    status: statusLabel(row?.status),
    deadlineText: isClosedStatus(row?.status) ? "Closed" : "Awaiting your response",
    created_at: row?.created_at ?? null,
    customer: customerName,
    ordered_at: row?.order?.created_at ?? null,
    delivery_at: row?.order_event?.created_at ?? null,
    lineItems: items.map((item) => ({
      name: String(item?.name?.name ?? item?.name ?? "Item"),
      quantity: Number(item?.units ?? item?.quantity ?? 1),
      unitPrice: Number(item?.unit_price ?? 0),
    })),
    order: row?.order_id != null ? String(row.order_id) : "",
    customerNote: String(meta.customer_note_on_product ?? row?.description ?? "").trim() || "—",
    disputeCategory: String(row?.reason ?? "").trim() || "—",
    disputeCategoryAccent: false,
    escrowAmount: Number.isFinite(amount) ? amount : 0,
    refundOption: String(meta.preferred_resolution_label ?? meta.preferred_resolution ?? "—"),
    itemCondition: CONDITION_LABELS[conditionKey] || conditionKey || "—",
    analysis: {
      expectationMismatch: {
        whatCustomerExpected: String(meta.expected ?? "").trim() || "—",
        whatCustomerGotInstead: String(meta.received ?? "").trim() || "—",
      },
      evidence: {
        customerMedia: evidenceSource
          .map((ev, i) => {
            const url = mediaUrl(ev?.data_url ?? ev?.url ?? ev?.uri)
            if (!url) return null
            const mime = String(ev?.mime ?? "")
            return {
              id: String(ev?.id ?? i),
              kind: mime.startsWith("video/") || ev?.kind === "video" ? "video" : "image",
              label: String(ev?.name ?? ev?.caption ?? ev?.label ?? "Evidence"),
              url,
            }
          })
          .filter(Boolean),
      },
    },
  }
}

const EVIDENCE_IMAGE_URL = /\.(jpe?g|png|gif|webp|avif|bmp|svg)(\?|#|$)/i

function evidenceFileKind(item) {
  if (item?.kind === "image" || item?.kind === "video") return item.kind
  const u = String(item?.url ?? "").toLowerCase()
  if (u.endsWith(".mp4") || u.endsWith(".webm") || u.endsWith(".mov") || u.includes("type=video")) {
    return "video"
  }
  if (EVIDENCE_IMAGE_URL.test(u) || u.startsWith("data:image/")) return "image"
  return "image"
}

function evidenceFormatLabel(item) {
  if (item?.format && String(item.format).trim()) return String(item.format).trim().toUpperCase()
  const u = String(item?.url ?? "")
  const ext = u.match(/\.([a-z0-9]+)(\?|#|$)/i)
  if (ext) return ext[1].toUpperCase()
  return evidenceFileKind(item) === "video" ? "VIDEO" : "IMAGE"
}

function disputeDetailStatusBadgeClass(status) {
  const v = String(status ?? "").toLowerCase()
  if (v.includes("resolved") || v.includes("closed") || v === "done") {
    return "dispute-detail-badge-status dispute-detail-badge-status--success"
  }
  if (v.includes("review") || v.includes("mediation") || v.includes("awaiting")) {
    return "dispute-detail-badge-status dispute-detail-badge-status--warning"
  }
  if (v.includes("open") || v.includes("pending")) {
    return "dispute-detail-badge-status dispute-detail-badge-status--info"
  }
  return "dispute-detail-badge-status dispute-detail-badge-status--neutral"
}

function disputeIdFromRoute(params, pathname) {
  const raw = params?.id
  if (raw != null && String(raw).trim() !== "") {
    try {
      return decodeURIComponent(String(raw))
    } catch {
      return String(raw)
    }
  }
  const m = typeof pathname === "string" ? pathname.match(/\/entrepreneur\/disputes\/([^/?#]+)/) : null
  if (!m?.[1]) return ""
  try {
    return decodeURIComponent(m[1])
  } catch {
    return m[1]
  }
}

export default function DisputeDetailPage() {
  const params = useParams()
  const pathname = usePathname()
  const disputeId = useMemo(() => disputeIdFromRoute(params, pathname), [params, pathname])
  const entrepreneurId = useSelector((s) => s.entrepreneur_id?.entrepreneur_id)
  const shopFromStore = useSelector((s) => s.entrepreneur_shop?.shop)

  const [detail, setDetail] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [moreOpen, setMoreOpen] = useState(false)
  const [evidenceViewer, setEvidenceViewer] = useState(null)
  const moreWrapRef = useRef(null)

  useEffect(() => {
    if (!disputeId || entrepreneurId == null) {
      setLoading(false)
      return
    }
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError("")
      try {
        const shopsRes = await getShopsByOwner(entrepreneurId)
        if (cancelled) return
        const shopList = Array.isArray(shopsRes?.shops) ? shopsRes.shops : []
        const preferredId = shopFromStore?.id ?? shopFromStore?.shop_id
        const shopId =
          preferredId != null && shopList.some((s) => String(shopRowId(s)) === String(preferredId))
            ? preferredId
            : shopRowId(shopList[0])
        if (shopId == null) throw new Error("No shop selected.")
        const res = await fetch(
          `/api/backend/shop/${shopId}/dispute/${encodeURIComponent(disputeId)}/${entrepreneurId}`,
          { credentials: "include" }
        )
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json?.error || "Could not load dispute.")
        if (cancelled) return
        setDetail(mapDisputeDetail(json?.dispute ?? json))
      } catch (e) {
        if (!cancelled) {
          setDetail(null)
          setError(e?.message || "Could not load dispute.")
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [disputeId, entrepreneurId, shopFromStore?.id, shopFromStore?.shop_id])

  useEffect(() => {
    if (!moreOpen) return
    const onDoc = (e) => {
      const el = moreWrapRef.current
      if (el && !el.contains(e.target)) setMoreOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [moreOpen])

  useEffect(() => {
    if (!evidenceViewer) return undefined
    const onKey = (e) => {
      if (e.key === "Escape") setEvidenceViewer(null)
    }
    document.addEventListener("keydown", onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [evidenceViewer])

  if (loading) {
    return <EntrepreneurLoadingBackdrop text="Loading dispute..." />
  }

  if (error || !detail) {
    return (
      <div className="dispute-detail-page">
        <Link href="/entrepreneur/disputes" className="dispute-detail-back">
          <span aria-hidden>←</span> Back
        </Link>
        <p>{error || "Dispute not found."}</p>
      </div>
    )
  }

  return (
    <>
      <div className="dispute-detail-narrow" role="status">
        <p className="dispute-detail-narrow-title">Dispute details</p>
        <p className="dispute-detail-narrow-text">
          Open this page on a large display (1200px or wider) for the full dispute workspace.
        </p>
      </div>

      <div className="dispute-detail-page">
        <Link href="/entrepreneur/disputes" className="dispute-detail-back">
          <span aria-hidden>←</span> Back
        </Link>

        <h1 className="dispute-detail-title">
          {detail.title}
          {disputeId ? (
            <span className="dispute-detail-title-id" title="Dispute reference">
              {" "}
              · {disputeId}
            </span>
          ) : null}
        </h1>

        <div className="dispute-detail-hero-row">
          <span className={disputeDetailStatusBadgeClass(detail.status)}>{detail.status ?? "—"}</span>
          
          <span className="dispute-detail-opened" title="Dispute opened">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
              <rect x="3" y="4" width="18" height="18" rx="2" stroke="currentColor" strokeWidth="2" />
              <path d="M3 10h18M8 2v4M16 2v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <time dateTime={detail.created_at ? String(detail.created_at) : undefined}>
              {detail.created_at ? `Opened ${formatDisputeOpenedAt(detail.created_at)}` : "—"}
            </time>
          </span>
          <span className="dispute-detail-deadline">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
              <path d="M12 7v5l3 2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            {detail.deadlineText}
          </span>
        </div>

        <div className="dispute-detail-meta-grid">
          <div>
            <span className="dispute-detail-meta-label">Customer</span>
            <p className="dispute-detail-meta-value">{detail.customer}</p>
          </div>
          <div>
            <span className="dispute-detail-meta-label">Order date</span>
            <p className="dispute-detail-meta-value">
              {detail.ordered_at ? (
                <time dateTime={String(detail.ordered_at)}>{formatOrderDateOnly(detail.ordered_at)}</time>
              ) : (
                "—"
              )}
            </p>
          </div>
          <div>
            <span className="dispute-detail-meta-label">Delivery date</span>
            <p className="dispute-detail-meta-value">
              {detail.delivery_at ? (
                <time dateTime={String(detail.delivery_at)}>{formatOrderDateOnly(detail.delivery_at)}</time>
              ) : (
                "—"
              )}
            </p>
          </div>
          <div>
            <span className="dispute-detail-meta-label">Order no</span>
            <p className="dispute-detail-meta-value">
              {detail?.order != null && String(detail.order).trim() !== "" ? (
                <Link href={`/entrepreneur/orders/${encodeURIComponent(String(detail.order).trim())}`}>
                  #{String(detail.order).trim()}
                </Link>
              ) : (
                "—"
              )}
            </p>
          </div>
          <div className="dispute-detail-meta-span" style={{padding: "unset"}}>
            {Array.isArray(detail.lineItems) && detail.lineItems.length > 0 ? (
              <div className="dispute-detail-order-wrap">
                <table className="dispute-detail-order-table">
                  <thead>
                    <tr>
                      <th scope="col">Item</th>
                      <th scope="col" className="dispute-detail-order-th-num">
                        Qty
                      </th>
                      <th scope="col" className="dispute-detail-order-th-num">
                        Unit price
                      </th>
                      <th scope="col" className="dispute-detail-order-th-num">
                        total
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.lineItems.map((line, i) => {
                      const qty = Number(line.quantity)
                      const unit = Number(line.unitPrice)
                      const lineTotal =
                        Number.isFinite(qty) && Number.isFinite(unit) ? qty * unit : NaN
                      return (
                        <tr key={i}>
                          <td className="dispute-detail-order-td-item">{line.name ?? "—"}</td>
                          <td className="dispute-detail-order-td-num">
                            {Number.isFinite(qty) ? qty : "—"}
                          </td>
                          <td className="dispute-detail-order-td-num">
                            {formatAmount(line.unitPrice, detail.amountCurrency)}
                          </td>
                          <td className="dispute-detail-order-td-num dispute-detail-order-td-line-total">
                            {Number.isFinite(lineTotal)
                              ? formatAmount(lineTotal, detail.amountCurrency)
                              : "—"}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="dispute-detail-meta-value">—</p>
            )}
          </div>
        </div>

        <section className="dispute-detail-note-section" aria-labelledby="customer-note-heading">
          <h2 id="customer-note-heading" className="dispute-detail-note-head">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="M4 4h16v12H8l-4 4V4z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
            Customer note:
          </h2>
          <p className="dispute-detail-note-body">&ldquo;{detail.customerNote}&rdquo;</p>
        </section>

        <h2 className="dispute-detail-section-title">Dispute Analysis Summary</h2>
        <div className="dispute-detail-cards">
          <article className="dispute-detail-card">
            <h3 className="dispute-detail-card-head">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path d="M12 3l7 4v5c0 5-3.5 9-7 11-3.5-2-7-6-7-11V7l7-4z" stroke="currentColor" strokeWidth="2" />
              </svg>
              Dispute Details
            </h3>

            <div className="dispute-detail-card-row">
              <span className="dispute-detail-card-label">Dispute reason</span>
              <span className="dispute-detail-card-value">
                {detail.disputeCategory ?? "—"}
              </span>
            </div>

            <div className="dispute-detail-card-row">
              <span className="dispute-detail-card-label">Item condition</span>
              <span className="dispute-detail-card-value">
                {detail.itemCondition ?? "—"}
              </span>
            </div>
            <div className="dispute-detail-card-row">
              <span className="dispute-detail-card-label">Payment made to Escrow</span>
              <span className="dispute-detail-card-value">
                {formatAmount(detail.escrowAmount ?? detail.amountValue, detail.amountCurrency)}
              </span>
            </div>
            <div className="dispute-detail-card-row">
              <span className="dispute-detail-card-label">Customer preferred resolution</span>
              <span className="dispute-detail-card-value">{detail.refundOption ?? "—"}</span>
            </div>
          </article>

          <article className="dispute-detail-card">
            <h3 className="dispute-detail-card-head">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path
                  d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path d="M14 2v6h6" stroke="currentColor" strokeWidth="2" />
              </svg>
              Evidence
            </h3>
            
            <div className="dispute-detail-card-row dispute-detail-card-row--media">
              <span className="dispute-detail-card-label">{"Customer photos & video"}</span>
              {Array.isArray(detail.analysis?.evidence?.customerMedia) &&
              detail.analysis.evidence.customerMedia.length > 0 ? (
                <ul
                  className="dispute-detail-media-gallery"
                  role="list"
                  aria-label="Photos and video evidence from the customer"
                >
                  {detail.analysis.evidence.customerMedia.map((item, idx) => {
                    const kind = evidenceFileKind(item)
                    const fmt = evidenceFormatLabel(item)
                    const label = item.label ?? item.filename ?? "Evidence"
                    return (
                      <li key={item.id ?? item.url ?? `media-${idx}`} className="dispute-detail-media-item">
                        <button
                          type="button"
                          className="dispute-detail-media-tile"
                          onClick={() => setEvidenceViewer(item)}
                          aria-haspopup="dialog"
                          aria-label={`Open ${kind === "video" ? "video" : "image"}: ${label}`}
                        >
                          <span className="dispute-detail-media-badge">{fmt}</span>
                          <div className="dispute-detail-media-frame">
                            {kind === "video" ? (
                              <div className="dispute-detail-media-thumb-video">
                                <svg
                                  className="dispute-detail-media-play-icon"
                                  width="48"
                                  height="48"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  aria-hidden
                                >
                                  <circle cx="12" cy="12" r="11" fill="rgba(0,0,0,0.45)" stroke="rgba(255,255,255,0.5)" />
                                  <path d="M10 8l8 4-8 4V8z" fill="#fff" />
                                </svg>
                              </div>
                            ) : (
                              <div className="dispute-detail-media-thumb-img-wrap">
                                <Image
                                  src={item.url}
                                  alt=""
                                  className="dispute-detail-media-thumb-img"
                                  loading="lazy"
                                  decoding="async"
                                  unoptimized
                                  width={400}
                                  height={400}
                                />
                              </div>
                            )}
                          </div>
                          <p className="dispute-detail-media-caption">{label}</p>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="dispute-detail-media-empty">No photos or video evidence provided.</p>
              )}
            </div>
          </article>

          <article className="dispute-detail-card">
            <h3 className="dispute-detail-card-head">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
                <circle cx="12" cy="8" r="4" stroke="currentColor" strokeWidth="2" />
                <path d="M6 20v-1a6 6 0 0 1 12 0v1" stroke="currentColor" strokeWidth="2" />
              </svg>
              Customer Expectation Mismatch
            </h3>
            <div className="dispute-detail-card-row">
              <span className="dispute-detail-card-label">What the customer expected</span>
              <span className="dispute-detail-card-value">
                {detail.analysis?.expectationMismatch?.whatCustomerExpected ?? "—"}
              </span>
            </div>
            <div className="dispute-detail-card-row">
              <span className="dispute-detail-card-label">What the customer got instead</span>
              <span className="dispute-detail-card-value">
                {detail.analysis?.expectationMismatch?.whatCustomerGotInstead ?? "—"}
              </span>
            </div>
          </article>
        </div>

        <div className="dispute-detail-fab-wrap" role="toolbar" aria-label="Dispute actions">
          <button type="button" className="dispute-detail-fab dispute-detail-fab--accept">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path d="M5 13l4 4L19 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Accept
          </button>
          <button type="button" className="dispute-detail-fab dispute-detail-fab--secondary">
            Submit evidence
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
          <div className="dispute-detail-more-wrap" ref={moreWrapRef}>
            <button
              type="button"
              className="dispute-detail-fab dispute-detail-fab--more"
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              onClick={() => setMoreOpen((o) => !o)}
            >
              More
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
            {moreOpen ? (
              <div className="dispute-detail-more-menu" role="menu">
                <button type="button" className="dispute-detail-more-item" role="menuitem">
                  Escalate
                </button>
                <button type="button" className="dispute-detail-more-item" role="menuitem">
                  Request info from customer
                </button>
                <button type="button" className="dispute-detail-more-item" role="menuitem">
                  Close dispute
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {evidenceViewer ? (
        <div
          className="dispute-detail-evidence-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dispute-evidence-modal-title"
        >
          <button
            type="button"
            className="dispute-detail-evidence-modal-backdrop"
            aria-label="Close evidence viewer"
            onClick={() => setEvidenceViewer(null)}
          />
          <div
            className="dispute-detail-evidence-modal-panel"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dispute-detail-evidence-modal-head">
              <h2 id="dispute-evidence-modal-title" className="dispute-detail-evidence-modal-title">
                {evidenceViewer.label ?? evidenceViewer.filename ?? "Evidence"}
              </h2>
              <button
                type="button"
                className="dispute-detail-evidence-modal-close"
                aria-label="Close"
                onClick={() => setEvidenceViewer(null)}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <path
                    d="M6 6l12 12M18 6L6 18"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </div>
            <div className="dispute-detail-evidence-modal-body">
              {evidenceFileKind(evidenceViewer) === "video" ? (
                <video
                  key={evidenceViewer.id ?? evidenceViewer.url}
                  className="dispute-detail-evidence-modal-video"
                  controls
                  playsInline
                  preload="metadata"
                  src={evidenceViewer.url}
                >
                  <a href={evidenceViewer.url}>Download this video</a>
                </video>
              ) : (
                <Image
                  key={evidenceViewer.id ?? evidenceViewer.url}
                  src={evidenceViewer.url}
                  alt=""
                  className="dispute-detail-evidence-modal-img"
                  unoptimized
                  width={400}
                  height={400}
                />
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
