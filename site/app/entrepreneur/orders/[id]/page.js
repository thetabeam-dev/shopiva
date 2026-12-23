"use client"

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useDispatch, useSelector } from "react-redux"
import { getOrdersByShop, getShopOrderDetail, getShopsByOwner } from "../../../../lib/productApi"
import { useActivityLiveTick } from "../../../../lib/useActivityLiveTick"
import { emitVendorSocketAck } from "../../../../lib/activitySocket"
import { describeOrderProgress } from "../../../../lib/orderDetailUi"
import {
  FINAL_DELIVERY_HANDLER_OPTIONS,
  FULFILLMENT_TIMEFRAME_OPTIONS,
  SHIPPING_METHOD_OPTIONS,
  isValidTrackingPhone,
  isVendorOrderStopped,
  isVendorPickupOrder,
  mapShippingMethodToFinalHandler,
  optionLabel,
  phoneDigits,
  shippingUsesTrackingId,
  vendorActionKind,
  vendorActionLabel,
  vendorStatusKey,
  vendorStatusTheme,
  vendorTurnHint,
} from "../../../../lib/vendorOrderFlow"
import { getCookie } from "../../../../reusables/shopBackendAuth"
import { set_entrepreneur_shop_details } from "../../../../redux/entrepreneur/entrepreneur_shop"
import OrderProgress from "../../../../components/activities/OrderProgress"
import EntrepreneurLoadingBackdrop from "../../../../components/entrepreneur/EntrepreneurLoadingBackdrop"
import "./styles/s.css"
import "./styles/xxl.css"

const VendorOrderLocationMap = dynamic(() => import("./VendorOrderLocationMap"), { ssr: false })

function vendorActorId() {
  const token = getCookie("entrepreneur_secret")
  if (!token) return null
  try {
    const raw = (token.split(".")[1] || "").replace(/-/g, "+").replace(/_/g, "/")
    const padded = raw + "=".repeat((4 - (raw.length % 4)) % 4)
    const payload = JSON.parse(atob(padded))
    const id = Number(payload?.id ?? payload?.userId)
    return Number.isFinite(id) && id > 0 ? id : null
  } catch {
    return null
  }
}

function shopRowId(s) {
  return s?.id ?? s?.shop_id
}

function formatAmount(n) {
  const num = Number(n)
  if (Number.isNaN(num)) return "—"
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "NGN" }).format(num)
}

function productThumbLetters(product) {
  const p = String(product ?? "").trim()
  if (!p) return "?"
  const w = p.split(/\s+/).filter(Boolean)
  if (w.length >= 2) return (w[0][0] + w[1][0]).toUpperCase()
  return p.slice(0, 2).toUpperCase()
}

function jsAgo(value) {
  if (!value) return "—"
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  const seconds = Math.floor((Date.now() - d.getTime()) / 1000)
  if (seconds < 10) return "Just now"
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return d.toLocaleString()
}

function isCancelledOrderStatus(status) {
  return isVendorOrderStopped(status)
}

function customerConfirmedDelivery(status) {
  const n = vendorStatusKey(status)
  return n === "order_delivered" || n === "order_confirmed" || n === "order_completed"
}

function orderRowCustomerId(row) {
  const v = row?.customer_id ?? row?.customerId
  if (v == null || v === "") return null
  return v
}

function buildOrderInboxHref({ customerId, orderId, shopId }) {
  const params = new URLSearchParams()
  params.set("customerId", String(customerId))
  if (orderId != null && String(orderId) !== "") params.set("orderId", String(orderId))
  if (shopId != null && String(shopId) !== "") params.set("shopId", String(shopId))
  return `/entrepreneur/inbox?${params.toString()}`
}

function workspaceStorageKey(shopId, orderId) {
  return `deedyte_vendor_order_workspace_v1_${shopId}_${orderId}`
}

function newId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function loadWorkspace(shopId, orderId) {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(workspaceStorageKey(shopId, orderId))
    if (!raw) return null
    const data = JSON.parse(raw)
    if (!data || typeof data !== "object") return null
    return data
  } catch {
    return null
  }
}

function saveWorkspace(shopId, orderId, payload) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(workspaceStorageKey(shopId, orderId), JSON.stringify(payload))
  } catch {
    /* ignore quota */
  }
}

function pickAddressField(obj, keys) {
  if (!obj || typeof obj !== "object") return ""
  for (const k of keys) {
    const v = obj[k]
    if (v != null && String(v).trim() !== "") return String(v).trim()
  }
  return ""
}

function formatVendorShippingAddress(raw) {
  if (raw == null) return "—"

  let data = raw
  if (typeof raw === "string") {
    const t = raw.trim()
    if (t === "") return "—"
    if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
      try {
        data = JSON.parse(t)
      } catch {
        return `Address:\n${t}`
      }
    } else {
      return `Address:\n${t}`
    }
  }

  if (typeof data === "object" && data !== null && !Array.isArray(data)) {
    const oneLine = pickAddressField(data, [
      "formatted_address",
      "formattedAddress",
      "full_address",
      "fullAddress",
      "label",
      "summary",
    ])
    if (oneLine) return `Full address:\n${oneLine}`

    const nested = data.shipping ?? data.Shipping ?? data.delivery ?? data.address
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const inner = formatVendorShippingAddress(nested)
      if (inner && inner !== "—") return inner
    }

    const city = pickAddressField(data, ["city", "town", "lga", "municipality"])
    const state = pickAddressField(data, ["state", "province", "region", "state_code", "stateCode"])
    const line1 = pickAddressField(data, [
      "street",
      "address",
      "street_address",
      "streetAddress",
      "address_line_1",
      "addressLine1",
      "line1",
    ])
    const line2 = pickAddressField(data, [
      "address_line_2",
      "addressLine2",
      "line2",
      "area",
      "district",
      "neighborhood",
      "landmark",
    ])
    const zip = pickAddressField(data, ["zip", "postal_code", "postalCode", "zip_code", "zipCode"])
    const country = pickAddressField(data, ["country", "country_name", "countryName"])

    const locality =
      city && state && city.toLowerCase() !== state.toLowerCase()
        ? `${city} · ${state}`
        : city || state || ""

    const streetPart = [line1, line2].filter(Boolean).join(" · ")

    const blocks = []
    if (locality) blocks.push(`City / state: ${locality}`)
    if (streetPart) blocks.push(`Street address: ${streetPart}`)
    if (zip) blocks.push(`Postal code: ${zip}`)
    if (country) blocks.push(`Country: ${country}`)

    if (blocks.length) return blocks.join("\n\n")

    return "—"
  }

  if (Array.isArray(data)) {
    const parts = data.map((x) => formatVendorShippingAddress(x)).filter((s) => s && s !== "—")
    if (!parts.length) return "—"
    if (parts.length === 1) return parts[0]
    return parts.map((inner, i) => `Address ${i + 1}:\n${inner}`).join("\n\n")
  }

  const s = String(data).trim()
  if (s === "[object Object]") return "—"
  return s ? `Address:\n${s}` : "—"
}

function resolveOrderAddress(order) {
  if (!order) return "—"
  const candidates = [
    order?.shipping_address,
    order?.delivery_address,
    order?.address,
    order?.shippingaddress,
    order?.customer_address,
    order?.customeraddress,
    order?.shipping,
    order?.delivery,
  ]
  for (const v of candidates) {
    if (v == null) continue
    const out = formatVendorShippingAddress(v)
    if (out && out !== "—") return out
  }
  return "—"
}

function pickFiniteCoord(...candidates) {
  for (const c of candidates) {
    const n = Number(c)
    if (Number.isFinite(n)) return n
  }
  return null
}

function resolveOrderDate(order) {
  const raw = order?.date ?? order?.ordered_at ?? order?.created_at
  if (!raw) return "—"
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return String(raw)
  return d.toLocaleString(undefined, {
    dateStyle: "long",
    timeStyle: "short",
  })
}

function paymentLooksSettled(paymentText) {
  const t = String(paymentText ?? "").toLowerCase()
  return t.includes("paid") || t.includes("success") || t.includes("complete")
}

export default function VendorOrderDetailPage() {
  const params = useParams()
  const router = useRouter()
  const dispatch = useDispatch()
  const orderIdParam = params?.id != null ? String(params.id) : ""

  const entrepreneurId = useSelector((s) => s.entrepreneur_id?.entrepreneur_id)
  const shopFromStore = useSelector((s) => s.entrepreneur_shop?.shop)

  const [shops, setShops] = useState([])
  const [order, setOrder] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const [tags, setTags] = useState("")
  const [timeline, setTimeline] = useState([])
  const [commentDraft, setCommentDraft] = useState("")
  const [orderDetail, setOrderDetail] = useState(null)

  const [moreOpen, setMoreOpen] = useState(false)
  const moreWrapRef = useRef(null)

  const [statusAction, setStatusAction] = useState(null)
  const [statusActionError, setStatusActionError] = useState("")
  const [actionModal, setActionModal] = useState(null)
  const [infoOpen, setInfoOpen] = useState(false)
  const [startedProcessing, setStartedProcessing] = useState(false)
  const [shipWithinCommitment, setShipWithinCommitment] = useState(false)
  const [handedOffForShipping, setHandedOffForShipping] = useState(false)
  const [withinCommittedTimeframe, setWithinCommittedTimeframe] = useState(false)
  const [shippingMethod, setShippingMethod] = useState("")
  const [estimatedDelivery, setEstimatedDelivery] = useState("")
  const [logisticProvider, setLogisticProvider] = useState("")
  const [trackingId, setTrackingId] = useState("")
  const [confirmOutForDelivery, setConfirmOutForDelivery] = useState(false)
  const [finalDeliveryHandler, setFinalDeliveryHandler] = useState("")
  const [riderContact, setRiderContact] = useState("")
  const [pickupStationAddress, setPickupStationAddress] = useState("")
  const [deliveredConfirmed, setDeliveredConfirmed] = useState(false)

  const [mapPoint, setMapPoint] = useState(null)
  const [mapStatus, setMapStatus] = useState("")

  const selectedShopId = useMemo(() => {
    if (!shops.length) return ""
    const pid = shopFromStore?.id ?? shopFromStore?.shop_id
    if (pid != null && shops.some((s) => String(shopRowId(s)) === String(pid))) return String(pid)
    return String(shopRowId(shops[0]) ?? "")
  }, [shops, shopFromStore?.id, shopFromStore?.shop_id])

  const persistWorkspace = useCallback(
    (patch) => {
      const shopId = selectedShopId
      const oid = order?.order_id
      if (!shopId || oid == null) return
      const prev = loadWorkspace(shopId, oid) || {}
      const next = { ...prev, ...patch }
      saveWorkspace(shopId, oid, next)
    },
    [order?.order_id, selectedShopId]
  )

  const shippingAddressLine = useMemo(() => resolveOrderAddress(order), [order])

  const orderLat = useMemo(
    () => pickFiniteCoord(order?.customer_lat, order?.latitude, order?.lat),
    [order?.customer_lat, order?.latitude, order?.lat, order?.order_id]
  )
  const orderLng = useMemo(
    () => pickFiniteCoord(order?.customer_lng, order?.longitude, order?.lng, order?.lon),
    [order?.customer_lng, order?.longitude, order?.lng, order?.lon, order?.order_id]
  )

  useEffect(() => {
    setMapPoint(null)
    setMapStatus("")
    if (!order) return

    if (orderLat != null && orderLng != null) {
      setMapPoint({ lat: orderLat, lng: orderLng })
      setMapStatus("Location from order coordinates.")
      return
    }

    const addr = shippingAddressLine
    if (!addr || addr === "—") {
      setMapStatus("No coordinates or shipping address on file for this order.")
      return
    }

    let cancelled = false
    setMapStatus("Placing address on the map…")

    ;(async () => {
      try {
        const q = encodeURIComponent(addr)
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1&countrycodes=ng`,
          {
            headers: {
              Accept: "application/json",
              "User-Agent": "DeedyteVendorOrderMap/1.0 (https://deedyte.com)",
            },
          }
        )
        if (cancelled) return
        if (!res.ok) {
          setMapStatus("Could not look up this address on the map.")
          return
        }
        const arr = await res.json().catch(() => [])
        const hit = Array.isArray(arr) && arr[0] ? arr[0] : null
        if (!hit) {
          setMapStatus("No map match for this address.")
          return
        }
        const lat = Number(hit.lat)
        const lng = Number(hit.lon)
        if (cancelled || !Number.isFinite(lat) || !Number.isFinite(lng)) {
          if (!cancelled) setMapStatus("Could not read coordinates for this address.")
          return
        }
        setMapPoint({ lat, lng })
        setMapStatus("Approximate pin from shipping address (OpenStreetMap).")
      } catch {
        if (!cancelled) setMapStatus("Could not load map lookup.")
      }
    })()

    return () => {
      cancelled = true
    }
  }, [order?.order_id, orderLat, orderLng, shippingAddressLine])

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
    if (!actionModal && !infoOpen) return
    const onKey = (e) => {
      if (e.key === "Escape" && statusAction == null) {
        setStatusActionError("")
        setActionModal(null)
        setInfoOpen(false)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [actionModal, infoOpen, statusAction])

  useEffect(() => {
    setActionModal(null)
    setInfoOpen(false)
    setStatusActionError("")
  }, [order?.order_id])

  const liveTick = useActivityLiveTick("order")
  const loadedOrderId = useRef("")

  useEffect(() => {
    if (entrepreneurId == null) {
      setLoading(false)
      setOrder(null)
      return
    }
    let cancelled = false
    const silent = loadedOrderId.current === orderIdParam
    ;(async () => {
      if (!silent) {
        setLoading(true)
        setOrder(null)
        setError("")
      }
      try {
        const shopsRes = await getShopsByOwner(entrepreneurId)
        if (cancelled) return
        const shopList = Array.isArray(shopsRes?.shops) ? shopsRes.shops : []
        setShops(shopList)
        if (shopList.length === 0) {
          setOrder(null)
          setError("No shop found.")
          return
        }
        const preferredId = shopFromStore?.id ?? shopFromStore?.shop_id
        const shopId =
          preferredId != null && shopList.some((s) => String(shopRowId(s)) === String(preferredId))
            ? preferredId
            : shopRowId(shopList[0])
        if (shopId == null) {
          setOrder(null)
          setError("No shop selected.")
          return
        }
        const { orders } = await getOrdersByShop(shopId, entrepreneurId)
        if (cancelled) return
        const rows = Array.isArray(orders) ? orders : []
        const found = rows.find((r) => String(r?.order_id ?? "") === orderIdParam) || null
        if (!found) {
          setOrder(null)
          setOrderDetail(null)
          setError("Order not found for this shop.")
          return
        }
        let detail = null
        try {
          detail = await getShopOrderDetail(shopId, found.order_id, entrepreneurId)
        } catch {
          detail = null
        }
        if (cancelled) return
        const detailOrder = detail?.order && typeof detail.order === "object" ? detail.order : null
        setOrderDetail(detail)
        setOrder({
          ...found,
          ...(detailOrder
            ? {
                status: detailOrder.fulfillment_status ?? found.status,
                payment: detailOrder.payment_status ?? found.payment,
                delivery: detailOrder.shipping_method ?? found.delivery,
                shipping_address: detailOrder.shipping_address ?? found.shipping_address,
                shipping_method: detailOrder.shipping_method ?? found.delivery,
                shipping_fee: detailOrder.shipping_fee,
                tracking_number: detailOrder.tracking_number,
                logistic_provider: detailOrder.logistic_provider,
                estimated_delivery_date: detailOrder.estimated_delivery_date,
                is_pickup: detailOrder.is_pickup,
                buyer_fulfillment: detailOrder.buyer_fulfillment,
                customer_id: detailOrder.customer_id ?? found.customer_id,
              }
            : {}),
        })
        loadedOrderId.current = orderIdParam
        if (silent) return

        const ws = loadWorkspace(String(shopId), found.order_id)
        setTags(ws && typeof ws === "object" && typeof ws.tags === "string" ? ws.tags : "")
        setTimeline(ws && typeof ws === "object" && Array.isArray(ws.timeline) ? ws.timeline : [])
      } catch (e) {
        if (!cancelled) {
          setOrder(null)
          setError(e?.message || "Could not load order.")
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [entrepreneurId, shopFromStore?.id, shopFromStore?.shop_id, orderIdParam, liveTick])

  useEffect(() => {
    if (!order?.order_id || !selectedShopId) return
    persistWorkspace({ tags, timeline })
  }, [order?.order_id, persistWorkspace, tags, timeline])

  const onShopSelect = (e) => {
    const id = e.target.value
    const shop = shops.find((s) => String(shopRowId(s)) === String(id))
    if (shop) dispatch(set_entrepreneur_shop_details(shop))
  }

  const paymentSettled = paymentLooksSettled(order?.payment)
  const statusKey = vendorStatusKey(order?.status)
  const statusTheme = vendorStatusTheme(order?.status)
  const orderEvents = Array.isArray(orderDetail?.order_events) ? orderDetail.order_events : []
  const isPickup = isVendorPickupOrder(order, orderEvents)
  const customerFulfillmentComplete = customerConfirmedDelivery(order?.status)
  const fulfillmentBadgeOk = customerFulfillmentComplete
  const fulfillmentBadgeText = statusTheme.label
  const isCancelled = isCancelledOrderStatus(order?.status)
  const actionKind = vendorActionKind(statusKey, isPickup)
  const nextActionLabel = vendorActionLabel(statusKey, isPickup)
  const canCollectPayment =
    customerFulfillmentComplete && !paymentSettled && !isCancelled && statusAction == null

  const chatHref = useMemo(() => {
    const cid = orderRowCustomerId(order)
    if (cid == null || !order) return ""
    return buildOrderInboxHref({
      customerId: cid,
      orderId: order?.order_id,
      shopId: selectedShopId,
    })
  }, [order, selectedShopId])

  const resetActionForm = () => {
    setStartedProcessing(false)
    setShipWithinCommitment(false)
    setHandedOffForShipping(false)
    setWithinCommittedTimeframe(false)
    setShippingMethod(isPickup ? "customer_pickup" : String(order?.shipping_method ?? order?.delivery ?? ""))
    setEstimatedDelivery(String(order?.estimated_delivery_date ?? ""))
    setLogisticProvider(String(order?.logistic_provider ?? ""))
    setTrackingId(phoneDigits(order?.tracking_number).slice(0, 11))
    setConfirmOutForDelivery(false)
    setFinalDeliveryHandler(isPickup ? "customer_pickup_hub" : mapShippingMethodToFinalHandler(order?.shipping_method ?? order?.delivery))
    setRiderContact(phoneDigits(order?.tracking_number).slice(0, 11))
    setPickupStationAddress("")
    setDeliveredConfirmed(false)
    setStatusActionError("")
  }

  const openVendorAction = () => {
    if (!order || isCancelled) {
      setInfoOpen(true)
      return
    }
    if (actionKind === "info") {
      setInfoOpen(true)
      return
    }
    resetActionForm()
    setActionModal(actionKind)
  }

  const postComment = () => {
    const t = commentDraft.trim()
    if (!t || !order || isCancelled) return
    setTimeline((prev) => [
      {
        id: newId(),
        at: new Date().toISOString(),
        kind: "comment",
        text: t,
      },
      ...prev,
    ])
    setCommentDraft("")
  }

  const applyOrderUpdate = (result) => {
    const nextStatus = result?.order?.fulfillment_status
    if (nextStatus) {
      setOrder((prev) => (prev ? { ...prev, status: nextStatus } : prev))
    }
    if (result) setOrderDetail(result)
  }

  const submitVendorAction = async () => {
    if (!order || entrepreneurId == null || !actionModal) return
    const orderId = Number(order.order_id)
    const actorId = vendorActorId() || Number(entrepreneurId)
    const recipient = orderRowCustomerId(order)
    if (!Number.isFinite(orderId) || orderId <= 0 || !actorId) {
      setStatusActionError("This order could not be updated.")
      return
    }

    const base = {
      order_id: orderId,
      actor_type: "vendor",
      actor_id: actorId,
      outcome: "success",
      notes: "",
      recipient,
      app_role: "vendor",
    }

    let event = ""
    let payload = base
    if (actionModal === "processing") {
      if (!startedProcessing || !shipWithinCommitment) {
        setStatusActionError("Check both boxes to confirm you are processing this order on schedule.")
        return
      }
      event = "order_processing"
      payload = {
        ...base,
        event_type: "processing",
        stage: "order_processing",
        meta: {
          started_processing: true,
          ship_within_commitment: true,
          fulfillment: isPickup ? "pickup" : "delivery",
        },
      }
    } else if (actionModal === "shipping") {
      if (!handedOffForShipping || !withinCommittedTimeframe) {
        setStatusActionError(
          isPickup
            ? "Confirm both statements before you mark this order ready for pickup."
            : "Confirm both statements before you mark this order as shipping.",
        )
        return
      }
      const method = isPickup ? "customer_pickup" : shippingMethod
      if (!isPickup && !method) {
        setStatusActionError("Select how this order is being sent.")
        return
      }
      if (!estimatedDelivery) {
        setStatusActionError(isPickup ? "Select when the order will be ready for pickup." : "Select when the customer should expect delivery.")
        return
      }
      if (!isPickup && shippingUsesTrackingId(method)) {
        if (!logisticProvider.trim()) {
          setStatusActionError("Enter the logistics provider.")
          return
        }
        if (!isValidTrackingPhone(trackingId)) {
          setStatusActionError("Enter an 11-digit logistics phone number starting with 0.")
          return
        }
      }
      event = "order_shipping"
      payload = {
        ...base,
        event_type: isPickup ? "delivery" : "shipping",
        stage: isPickup ? "order_out_for_delivery" : "order_shipping",
        meta: {
          handed_off_for_shipping: true,
          within_committed_timeframe: true,
          shipping_method: method,
          shipping_method_label: optionLabel(
            isPickup ? [{ label: "Customer pickup", value: "customer_pickup" }] : SHIPPING_METHOD_OPTIONS,
            method,
          ),
          estimated_delivery: estimatedDelivery,
          estimated_delivery_label: optionLabel(FULFILLMENT_TIMEFRAME_OPTIONS, estimatedDelivery),
          logistic_provider: !isPickup && shippingUsesTrackingId(method) ? logisticProvider.trim() : null,
          tracking_id: !isPickup && shippingUsesTrackingId(method) ? trackingId.trim() : null,
          fulfillment: isPickup ? "pickup" : "delivery",
        },
      }
    } else if (actionModal === "out_for_delivery") {
      if (!confirmOutForDelivery) {
        setStatusActionError("Confirm that this order is out for final delivery before continuing.")
        return
      }
      if (!finalDeliveryHandler) {
        setStatusActionError("Select who is handling the final delivery.")
        return
      }
      const needsStation = shippingUsesTrackingId(order?.shipping_method ?? order?.delivery)
      if (needsStation && pickupStationAddress.trim().length < 8) {
        setStatusActionError("Enter the pickup station address.")
        return
      }
      if (needsStation && !isValidTrackingPhone(riderContact)) {
        setStatusActionError("Enter an 11-digit rider phone number starting with 0.")
        return
      }
      event = "order_out_for_delivery"
      payload = {
        ...base,
        event_type: "delivery",
        stage: "order_out_for_delivery",
        meta: {
          out_for_delivery_confirmed: true,
          final_delivery_handler: finalDeliveryHandler,
          final_delivery_handler_label: optionLabel(FINAL_DELIVERY_HANDLER_OPTIONS, finalDeliveryHandler),
          rider_contact: riderContact.trim() || null,
          pickup_station_address: needsStation ? pickupStationAddress.trim() : null,
          fulfillment: "delivery",
        },
      }
    } else if (actionModal === "delivered") {
      if (!deliveredConfirmed) {
        setStatusActionError(
          isPickup
            ? "Confirm that the customer has collected this order from your shop."
            : "Confirm that the order was delivered to the customer.",
        )
        return
      }
      event = "order_delivered"
      payload = {
        ...base,
        event_type: "delivered",
        stage: "order_delivered",
        meta: {
          delivered_confirmed: true,
          fulfillment: isPickup ? "pickup" : "delivery",
        },
      }
    } else {
      return
    }

    setStatusActionError("")
    setStatusAction(actionModal)
    try {
      if (statusKey === "payment_received") {
        const accepted = await emitVendorSocketAck("order_acceptance", {
          ...base,
          event_type: "acceptance",
          stage: "order_accepted",
          meta: { auto_accepted: true, reason: "priced_order_paid" },
        })
        if (!accepted?.success) {
          setStatusActionError(accepted?.message || "Could not start this order.")
          return
        }
      }
      const response = await emitVendorSocketAck(event, payload)
      if (!response?.success) {
        setStatusActionError(response?.message || "Could not update this order.")
        return
      }
      applyOrderUpdate(response.result)
      setTimeline((prev) => [
        {
          id: newId(),
          at: new Date().toISOString(),
          kind: "system",
          text: `Order moved to ${vendorStatusTheme(response.result?.order?.fulfillment_status || payload.stage).label}.`,
        },
        ...prev,
      ])
      setActionModal(null)
    } catch (e) {
      setStatusActionError(e?.message || "Could not update this order.")
    } finally {
      setStatusAction(null)
    }
  }

  const amountNum = Number(order?.amount)
  const subtotal = Number.isFinite(amountNum) ? amountNum : 0
  const qtySafe = Math.max(1, Number(order?.qty) || 1)
  const unitPrice = Number.isFinite(amountNum) ? amountNum / qtySafe : 0

  return (
    <>
      <div className="vendor-order-narrow" role="status">
        <p className="vendor-order-narrow-title">Order details</p>
        <p className="vendor-order-narrow-text">
          Open this page on a large display (1200px or wider) for the full order workspace.
        </p>
      </div>

      <div
        className={`vendor-order-page${!loading && order && isCancelled ? " vendor-order-page--declined" : ""}`}
      >
        {loading ? <EntrepreneurLoadingBackdrop text="Loading order..." /> : null}
        {!loading && error ? <p className="vendor-order-status-err">{error}</p> : null}

        {!loading && order ? (
          <>
            <Link href="/entrepreneur/orders" className="vendor-order-back">
              <span aria-hidden>←</span> Orders
            </Link>

            <div className="vendor-order-interactive-root">
              <div>
            <div className="vendor-order-top">
              <div>
                <div className="vendor-order-title-row">
                  <h1 className="vendor-order-title">
                    #{order.order_id}
                    <span className="visually-hidden">Order details</span>
                  </h1>
                  <div className="vendor-order-badges" aria-label="Order status">
                    <span
                      className={`vendor-order-badge ${
                        paymentSettled ? "vendor-order-badge--payment-ok" : "vendor-order-badge--payment-warn"
                      }`}
                    >
                      {paymentSettled ? "Paid" : "Money in escrow"}
                    </span>
                    <span
                      className={`vendor-order-badge ${
                        fulfillmentBadgeOk ? "vendor-order-badge--fulfill-ok" : "vendor-order-badge--fulfill-warn"
                      }`}
                    >
                      {fulfillmentBadgeText}
                    </span>
                    <span className="vendor-order-badge vendor-order-badge--payment-ok" style={{ opacity: 0.9 }}>
                      {statusTheme.label}
                    </span>
                  </div>
                </div>
                <p className="vendor-order-subline">{resolveOrderDate(order)}</p>
              </div>

              <div className="vendor-order-actions">
                {/* {shops.length > 1 ? (
                  <select
                    aria-label="Shop"
                    className="vendor-order-btn vendor-order-btn--ghost"
                    value={selectedShopId}
                    onChange={onShopSelect}
                  >
                    {shops.map((shop, index) => {
                      const id = shopRowId(shop)
                      return (
                        <option value={String(id ?? "")} key={id != null ? String(id) : `shop-opt-${index}`}>
                          {shop?.name ?? shop?.Name ?? "—"}
                        </option>
                      )
                    })}
                  </select>
                ) : null} */}
                <button type="button" className="vendor-order-btn vendor-order-btn--ghost" disabled title="Coming soon">
                  Restock
                </button>
                <button type="button" className="vendor-order-btn vendor-order-btn--ghost" disabled title="Coming soon">
                  Edit
                </button>
                <div className="vendor-order-more-wrap" ref={moreWrapRef}>
                  {/* <button
                    type="button"
                    className="vendor-order-btn vendor-order-btn--ghost"
                    aria-expanded={moreOpen}
                    onClick={() => setMoreOpen((o) => !o)}
                  >
                    More actions
                  </button> */}
                  {moreOpen ? (
                    <div className="vendor-order-more-panel" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreOpen(false)
                          window.print()
                        }}
                      >
                        Print page
                      </button>
                      <button type="button" role="menuitem" onClick={() => setMoreOpen(false)}>
                        Export (soon)
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="vendor-order-layout">
              <div className="vendor-order-main">
                <section className="vendor-order-card" aria-labelledby="vo-items-heading">
                  <div className="vendor-order-card-body">
                    <div className="vendor-order-card-head">
                      {/* <h2 id="vo-items-heading" className="vendor-order-card-title">
                        Order items
                      </h2>
                      <span
                        className={`vendor-order-badge ${
                          fulfillmentBadgeOk ? "vendor-order-badge--fulfill-ok" : "vendor-order-badge--fulfill-warn"
                        }`}
                      >
                        {fulfillmentBadgeText}
                      </span> */}
                      <div className="vendor-order-thumb" aria-hidden>
                        {productThumbLetters(order.product)}
                      </div>
                    </div>
                    <div className="vendor-order-item-row">
                      
                      <div>
                        <p className="vendor-order-item-name">{order.product ?? "—"}</p>
                        <p className="vendor-order-item-meta">
                          Qty {order.qty ?? 0}
                          {" · "}
                          {order.payment ?? "—"}
                          {order.delivery ? ` · ${order.delivery}` : ""}
                        </p>
                      </div>
                      <div className="vendor-order-item-price">
                        <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "#6b7280" }}>
                          {formatAmount(unitPrice)} × {qtySafe}
                        </div>
                        &nbsp;&nbsp;=&nbsp;&nbsp;
                        {formatAmount(order.amount)}
                      </div>
                      {/* <div className="vendor-order-item-actions">
                        <button type="button" className="vendor-order-btn vendor-order-btn--ghost" disabled title="Coming soon">
                          Fulfill item
                        </button>
                        <button type="button" className="vendor-order-btn vendor-order-btn--primary" disabled title="Coming soon">
                          Create shipping
                        </button>
                      </div> */}
                    </div>
                  </div>

                  <div className="vendor-order-stepper vendor-order-progress">
                    <OrderProgress
                      title="Order progress"
                      subtitle="Track where your order is right now"
                      progress={describeOrderProgress(statusKey, isPickup)}
                      stoppedNote={`This order is ${statusTheme.label.toLowerCase()}.`}
                    />
                    <p className="vendor-order-progress-hint">{vendorTurnHint(statusKey, isPickup)}</p>
                    <div className="vendor-order-item-actions">
                      <button
                        type="button"
                        className="vendor-order-btn vendor-order-btn--primary"
                        disabled={statusAction != null}
                        onClick={openVendorAction}
                      >
                        {nextActionLabel}
                      </button>
                      <button
                        type="button"
                        className="vendor-order-btn vendor-order-btn--ghost"
                        disabled={!chatHref || isCancelled}
                        onClick={() => {
                          if (chatHref) router.push(chatHref)
                        }}
                      >
                        Message customer
                      </button>
                    </div>
                  </div>
                </section>

                <section className="vendor-order-card" aria-labelledby="vo-pay-heading">
                  <div className="vendor-order-card-head">
                    <h2 id="vo-pay-heading" className="vendor-order-card-title">
                      Payment
                    </h2>
                    <span
                      className={`vendor-order-badge ${
                        paymentSettled ? "vendor-order-badge--payment-ok" : "vendor-order-badge--payment-warn"
                      }`}
                    >
                      {paymentSettled ? "Paid" : "Money in escrow"}
                    </span>
                  </div>
                  <div className="vendor-order-money-rows">
                    <div className="vendor-order-money-row">
                      <span>Subtotal</span>
                      <span className="vendor-order-money-val">{formatAmount(subtotal)}</span>
                    </div>
                    <div className="vendor-order-money-row">
                      <span>Charge</span>
                      <span className="vendor-order-money-val">Free</span>
                    </div>
                    <div className="vendor-order-money-row">
                      <span>Shipping</span>
                      <span className="vendor-order-money-val">{order.delivery ? String(order.delivery) : "—"}</span>
                    </div>
                    <div className="vendor-order-money-row vendor-order-money-row--total">
                      <span>Total</span>
                      <span className="vendor-order-money-val">{formatAmount(order.amount)}</span>
                    </div>
                  </div>
                  <p style={{ margin: "14px 0 0", fontSize: "0.875rem", color: "#6b7280" }}>
                    {paymentSettled
                      ? "Payment recorded on this order."
                      : "Customer funds are in escrow until this order is paid out — follow up in Messages if needed."}
                  </p>
                  <div className="vendor-order-item-actions" style={{ marginTop: 16 }}>
                    {/* <button type="button" className="vendor-order-btn vendor-order-btn--ghost" disabled title="Coming soon">
                      Send invoice
                    </button> */}
                    <button
                      type="button"
                      className="vendor-order-btn vendor-order-btn--primary"
                      disabled={!canCollectPayment}
                      title={
                        isCancelled
                          ? undefined
                          : !customerFulfillmentComplete
                            ? "Available after the customer confirms delivery and the order is fulfilled."
                            : paymentSettled
                              ? "Payment is already recorded for this order."
                              : "Coming soon"
                      }
                    >
                      Collect payment
                    </button>
                  </div>
                </section>

                <section className="vendor-order-card" aria-labelledby="vo-timeline-heading">
                  <h2 id="vo-timeline-heading" className="vendor-order-card-title" style={{ marginBottom: 14 }}>
                    Timeline
                  </h2>
                  <div className="vendor-order-timeline-compose">
                    <textarea
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      placeholder="Leave an internal note…"
                      aria-label="Timeline comment"
                      readOnly={isCancelled}
                      disabled={isCancelled}
                    />
                    <button
                      type="button"
                      className="vendor-order-btn vendor-order-btn--primary"
                      disabled={isCancelled}
                      onClick={postComment}
                    >
                      Post
                    </button>
                  </div>
                  <ul className="vendor-order-timeline-list">
                    {timeline.map((ev) => (
                      <li key={ev.id} className="vendor-order-timeline-item">
                        <div className="vendor-order-timeline-icon" aria-hidden>
                          {ev.kind === "comment" ? "💬" : "●"}
                        </div>
                        <div className="vendor-order-timeline-body">
                          <p className="vendor-order-timeline-text">{ev.text}</p>
                          <time className="vendor-order-timeline-time" dateTime={ev.at}>
                            {jsAgo(ev.at)}
                          </time>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>

                {statusActionError ? <p className="vendor-order-status-err">{statusActionError}</p> : null}
              </div>

              <aside className="vendor-order-aside" aria-label="Order sidebar">
                <section className="vendor-order-card">
                  <h2 className="vendor-order-card-title" style={{ marginBottom: 10 }}>
                    Customer location
                  </h2>
                  <VendorOrderLocationMap
                    lat={mapPoint?.lat}
                    lng={mapPoint?.lng}
                    hasPin={mapPoint != null}
                    label="Delivery location"
                  />
                  <p className="vendor-order-map-status" role="status">
                    {mapStatus}
                  </p>
                </section>

                <section className="vendor-order-card">
                  <h2 className="vendor-order-card-title" style={{ marginBottom: 12 }}>
                    Buyer
                  </h2>
                  <p className="vendor-order-customer-name">{order?.customer ?? "Anonymous buyer"}</p>
                  <p className="vendor-order-customer-meta">
                    Deedyte keeps buyers anonymous on this side. You do not receive email, phone, or the buyer’s real
                    name—only what you need to ship below.
                  </p>
                </section>

                <section className="vendor-order-card">
                  <h2 className="vendor-order-card-title" style={{ marginBottom: 10 }}>
                    Shipping address
                  </h2>
                  {shippingAddressLine === "—" ? (
                    <p className="vendor-order-address vendor-order-muted">Not on file</p>
                  ) : (
                    <p className="vendor-order-address">{shippingAddressLine}</p>
                  )}
                </section>

                <section className="vendor-order-card">
                  <h2 className="vendor-order-card-title" style={{ marginBottom: 10 }}>
                    Fraud analysis
                  </h2>
                  <div className="vendor-order-fraud">
                    <div className="vendor-order-fraud-track" aria-hidden>
                      <span className="vendor-order-fraud-marker" />
                    </div>
                    <div className="vendor-order-fraud-labels">
                      <span>Low</span>
                      <span>Medium</span>
                      <span>High</span>
                    </div>
                    <p className="vendor-order-fraud-result">Low risk (placeholder)</p>
                  </div>
                </section>

                {/* <section className="vendor-order-card">
                  <h2 className="vendor-order-card-title" style={{ marginBottom: 10 }}>
                    Tags
                  </h2>
                  <input
                    className="vendor-order-tags-input"
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    placeholder="e.g. rush, wholesale"
                    aria-label="Order tags"
                  />
                </section> */}
              </aside>
            </div>
              </div>
            </div>
          </>
        ) : null}
      </div>

      {!loading && order && infoOpen ? (
        <div
          className="vendor-order-modal-backdrop"
          role="presentation"
          onClick={() => setInfoOpen(false)}
        >
          <div
            className="vendor-order-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vendor-order-info-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="vendor-order-info-title" className="vendor-order-modal-title">
              {statusTheme.label}
            </h2>
            <p className="vendor-order-modal-body">{vendorTurnHint(statusKey, isPickup)}</p>
            <div className="vendor-order-modal-actions">
              <button
                type="button"
                className="vendor-order-btn vendor-order-btn--primary"
                onClick={() => setInfoOpen(false)}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {!loading && order && actionModal ? (
        <div
          className="vendor-order-modal-backdrop"
          role="presentation"
          onClick={() => {
            if (statusAction == null) {
              setStatusActionError("")
              setActionModal(null)
            }
          }}
        >
          <div
            className="vendor-order-modal vendor-order-modal--action"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vendor-order-action-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="vendor-order-action-title" className="vendor-order-modal-title">
              {nextActionLabel}
            </h2>
            {actionModal === "processing" ? (
              <>
                <p className="vendor-order-modal-body">
                  Confirm you are actively preparing this order and will ship on time.
                </p>
                <label className="vendor-order-check">
                  <input
                    type="checkbox"
                    checked={startedProcessing}
                    onChange={(e) => setStartedProcessing(e.target.checked)}
                  />
                  I&apos;ve started processing this order
                </label>
                <label className="vendor-order-check">
                  <input
                    type="checkbox"
                    checked={shipWithinCommitment}
                    onChange={(e) => setShipWithinCommitment(e.target.checked)}
                  />
                  Order will ship within the required timeframe
                </label>
              </>
            ) : null}
            {actionModal === "shipping" ? (
              <>
                <p className="vendor-order-modal-body">
                  {isPickup
                    ? "Confirm the order is ready at your shop and still matches what you promised."
                    : "Confirm the order is on its way and still matches what you promised."}
                </p>
                <label className="vendor-order-check">
                  <input
                    type="checkbox"
                    checked={handedOffForShipping}
                    onChange={(e) => setHandedOffForShipping(e.target.checked)}
                  />
                  {isPickup
                    ? "This order is ready for the customer to pick up at my shop"
                    : "This order has been handed off for shipping"}
                </label>
                <label className="vendor-order-check">
                  <input
                    type="checkbox"
                    checked={withinCommittedTimeframe}
                    onChange={(e) => setWithinCommittedTimeframe(e.target.checked)}
                  />
                  This is within the committed timeframe
                </label>
                {!isPickup ? (
                  <label className="vendor-order-field">
                    Shipping method
                    <select value={shippingMethod} onChange={(e) => setShippingMethod(e.target.value)}>
                      <option value="">Select a method</option>
                      {SHIPPING_METHOD_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="vendor-order-field">
                  {isPickup ? "Ready for pickup" : "Delivery window"}
                  <select value={estimatedDelivery} onChange={(e) => setEstimatedDelivery(e.target.value)}>
                    <option value="">Select a window</option>
                    {FULFILLMENT_TIMEFRAME_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                {!isPickup && shippingUsesTrackingId(shippingMethod) ? (
                  <>
                    <label className="vendor-order-field">
                      Logistics provider
                      <input
                        value={logisticProvider}
                        onChange={(e) => setLogisticProvider(e.target.value)}
                        placeholder="Company or rider service"
                      />
                    </label>
                    <label className="vendor-order-field">
                      Logistics phone
                      <input
                        value={trackingId}
                        onChange={(e) => setTrackingId(e.target.value)}
                        inputMode="numeric"
                        placeholder="08012345678"
                      />
                    </label>
                  </>
                ) : null}
              </>
            ) : null}
            {actionModal === "out_for_delivery" ? (
              <>
                <p className="vendor-order-modal-body">
                  Confirm that this order is out for final delivery before continuing.
                </p>
                <label className="vendor-order-check">
                  <input
                    type="checkbox"
                    checked={confirmOutForDelivery}
                    onChange={(e) => setConfirmOutForDelivery(e.target.checked)}
                  />
                  This order is out for delivery
                </label>
                <label className="vendor-order-field">
                  Final delivery
                  <select
                    value={finalDeliveryHandler}
                    onChange={(e) => setFinalDeliveryHandler(e.target.value)}
                  >
                    <option value="">Select who is delivering</option>
                    {FINAL_DELIVERY_HANDLER_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                {shippingUsesTrackingId(order?.shipping_method ?? order?.delivery) ? (
                  <>
                    <label className="vendor-order-field">
                      Pickup station address
                      <input
                        value={pickupStationAddress}
                        onChange={(e) => setPickupStationAddress(e.target.value)}
                      />
                    </label>
                    <label className="vendor-order-field">
                      Rider contact
                      <input
                        value={riderContact}
                        onChange={(e) => setRiderContact(e.target.value)}
                        inputMode="numeric"
                        placeholder="08012345678"
                      />
                    </label>
                  </>
                ) : null}
              </>
            ) : null}
            {actionModal === "delivered" ? (
              <>
                <p className="vendor-order-modal-body">
                  {isPickup
                    ? "Confirm that the customer has collected this order from your shop."
                    : "Confirm that the order was delivered to the customer."}
                </p>
                <label className="vendor-order-check">
                  <input
                    type="checkbox"
                    checked={deliveredConfirmed}
                    onChange={(e) => setDeliveredConfirmed(e.target.checked)}
                  />
                  {isPickup
                    ? "I confirm that the customer has collected this order from my shop."
                    : "I confirm that this order was delivered to the customer."}
                </label>
              </>
            ) : null}
            {statusActionError ? <p className="vendor-order-modal-err">{statusActionError}</p> : null}
            <div className="vendor-order-modal-actions">
              <button
                type="button"
                className="vendor-order-btn vendor-order-btn--ghost"
                disabled={statusAction != null}
                onClick={() => {
                  setStatusActionError("")
                  setActionModal(null)
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="vendor-order-btn vendor-order-btn--primary"
                disabled={statusAction != null}
                onClick={() => void submitVendorAction()}
              >
                {statusAction ? "Updating…" : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
