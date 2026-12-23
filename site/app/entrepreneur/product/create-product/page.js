"use client"
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useSelector } from "react-redux"
import { useRouter, useSearchParams } from "next/navigation"

import Title from "../../../../components/entrepreneur/product/Title/Title"
import SaveBtn from "../../../../components/entrepreneur/product/Save/SaveBtn"
import SubmissionFinaleModal from "../../../../components/entrepreneur/product/SubmissionFinale/Modal"
import FillFormHintModal from "../../../../components/entrepreneur/product/SubmissionFinale/FillFormHintModal"
import Image from "../../../../components/entrepreneur/product/ImgSample/Image"
import Description from "../../../../components/entrepreneur/product/Description/Description"
import Price from "../../../../components/entrepreneur/product/Price/Price"
import Attribute from "../../../../components/entrepreneur/product/Attributes/Attributes"
import Inventory from "../../../../components/entrepreneur/product/Inventory/Inventory"
import Shipping from "../../../../components/entrepreneur/product/Shipping/Shipping"
import Variant from "../../../../components/entrepreneur/product/Variant/Variant"
import EntrepreneurLoadingBackdrop from "../../../../components/entrepreneur/EntrepreneurLoadingBackdrop"
import { isInvalidSessionMessage, redirectToLogin } from "../../../../reusables/verifyAuth"
import "./styles/xxl.css"
import "./styles/s.css"
import "./styles/layout.css"
import mvpCategoryData from "../../../../json/mvp_category.json"
import {
  createInventory,
  createProduct,
  deleteInventory,
  deleteProductImage,
  getProduct,
  getShop,
  getShopsByOwner,
  updateProduct,
  uploadProductImage,
} from "../../../../lib/productApi"
import {
  pickDefaultShopFromList,
  shopRowId,
} from "../../../../lib/entrepreneurDefaultShop"
import {
  addProductDraftKey,
  bulkDiscountIssue,
  GENDER_OPTIONS,
  MAX_PRODUCT_MEDIA,
  newBulkTier,
  newGeneratedProductId,
  normalizeBulkFormTier,
  normalizeStoredSpecifications,
  normalizeVariantRecord,
  resolveBulkUnitPrice,
  variantListIssue,
} from "../../../../lib/addProductForm"
import {
  buildMvpCategoryFilters,
  categoryRowUsesGender,
  formatMvpCategoryLabel,
  getGenderDrivenTypeOptions,
  isGenderDrivenCategory,
} from "../../../../lib/mvpCategory"
import { scanProductDescription } from "../../../../lib/productDescriptionScan"
import { parseShopCategories } from "../../../../lib/shopCategories"
import {
  fetchVendorCategories,
  parseCategoryVariantFields,
} from "../../../../lib/vendorCategories"
import {
  buildProductCreatePayloads,
  getVariantPriceRange,
} from "../../../../lib/vendorProductPayload"

const VARIANT_INLINE_MIN_WIDTH = 1200
const MOBILE_MAX_WIDTH = 480

function stripHtml(value) {
  return String(value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export default function CreateProduct() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const editId = searchParams.get("edit")
  const shopFromQuery = searchParams.get("shop")
  const entrepreneur_id = useSelector((s) => s.entrepreneur_id?.entrepreneur_id)
  const editProductId = useMemo(() => {
    const parsed = Number(editId ?? "")
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  }, [editId])

  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [type, setType] = useState("")
  const [brand, setBrand] = useState("")
  const [deliveryMethods, setdeliveryMethods] = useState({
    pickup: false,
    delivery: false,
  })
  const [variant, setVariant] = useState([])
  const [gender, setGender] = useState("")
  const [category, setCategory] = useState("")
  const [shipping, setShipping] = useState("")
  const [inventory, setInventory] = useState({
    qty: "",
    allow_backorders: false,
  })
  const [subCategory, setSubCategory] = useState("")
  const [errors, setErrors] = useState({})
  const [screenWidth, setScreenWidth] = useState(0)
  const [resolvedShopId, setResolvedShopId] = useState(null)
  const [shopDetails, setShopDetails] = useState(null)
  const [categoryRows, setCategoryRows] = useState([])
  const [categoryTree, setCategoryTree] = useState({})
  const [bootLoading, setBootLoading] = useState(true)
  const [bootError, setBootError] = useState("")
  const [editLoading, setEditLoading] = useState(!!editProductId)
  const [saveLoading, setSaveLoading] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [finaleModalOpen, setFinaleModalOpen] = useState(false)
  const [fillFormHintOpen, setFillFormHintOpen] = useState(false)
  const [missingFields, setMissingFields] = useState([])
  const [productId, setProductId] = useState(() => newGeneratedProductId())
  const [uploadedMedia, setUploadedMedia] = useState([])
  const [mediaUploading, setMediaUploading] = useState(false)
  const [mediaBusyText, setMediaBusyText] = useState("Uploading image...")
  const [mediaUploadError, setMediaUploadError] = useState("")
  const [bulkEnabled, setBulkEnabled] = useState(false)
  const [bulkTiers, setBulkTiers] = useState(() => [newBulkTier()])
  const [existingInventoryIds, setExistingInventoryIds] = useState([])
  const [draftReady, setDraftReady] = useState(editProductId != null)
  const [loadedSpecifications, setLoadedSpecifications] = useState({})
  const variantRef = useRef(null)

  const shopCategories = useMemo(
    () => parseShopCategories(shopDetails?.category),
    [shopDetails],
  )
  const categoryKey = String(category || shopCategories[0] || "").trim().toLowerCase()
  const productCategoryOptions = useMemo(() => {
    if (categoryKey && !shopCategories.includes(categoryKey)) {
      return [categoryKey, ...shopCategories]
    }
    return shopCategories
  }, [categoryKey, shopCategories])

  const filterSource = Object.keys(categoryTree).length ? categoryTree : mvpCategoryData
  const { subCategories, typesBySubCategory } = useMemo(
    () => buildMvpCategoryFilters(filterSource, categoryKey),
    [categoryKey, filterSource],
  )
  const categoryRow = useMemo(
    () => categoryRows.find((item) => item.category === categoryKey),
    [categoryKey, categoryRows],
  )
  const categoryVariantFields = useMemo(
    () => parseCategoryVariantFields(categoryRow?.variants),
    [categoryRow],
  )
  const isGenderCategory =
    isGenderDrivenCategory(categoryKey) || categoryRowUsesGender(categoryRow?.productType)
  const genderOptions = useMemo(() => {
    const keys = Object.keys(categoryRow?.productType ?? {})
      .map((key) => String(key).trim().toLowerCase())
      .filter((key) => GENDER_OPTIONS.includes(key))
    const fromCategory = GENDER_OPTIONS.filter((key) => keys.includes(key))
    return fromCategory.length ? fromCategory : GENDER_OPTIONS
  }, [categoryRow])
  const typeOptions = useMemo(() => {
    if (isGenderCategory) {
      const fromCategory = categoryRow?.productType?.[String(gender).trim().toLowerCase()]
      if (Array.isArray(fromCategory) && fromCategory.length) return fromCategory
      return getGenderDrivenTypeOptions(categoryKey, gender)
    }
    const sub = String(subCategory || "").trim()
    if (!sub) return []
    return typesBySubCategory.get(sub) ?? []
  }, [categoryKey, categoryRow, gender, isGenderCategory, subCategory, typesBySubCategory])

  const hasVariants = Array.isArray(variant) && variant.length > 0
  const variantStockTotal = hasVariants
    ? variant.reduce((total, item) => total + Number(item?.stock || 0), 0)
    : 0
  const derivedPrice = hasVariants ? getVariantPriceRange(variant) : ""

  const clearError = (field) => {
    setErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  useEffect(() => {
    const read = () => setScreenWidth(window.innerWidth)
    read()
    window.addEventListener("resize", read)
    return () => window.removeEventListener("resize", read)
  }, [])

  useEffect(() => {
    document.body.style.overflow = "hidden"
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!entrepreneur_id) return
      setBootLoading(true)
      setBootError("")
      try {
        const [{ shops }, categories] = await Promise.all([
          getShopsByOwner(entrepreneur_id),
          fetchVendorCategories().catch(() => ({ rows: [], categoryTree: {} })),
        ])
        if (cancelled) return
        setCategoryRows(categories.rows)
        setCategoryTree(
          Object.keys(categories.categoryTree || {}).length
            ? categories.categoryTree
            : mvpCategoryData,
        )
        const queryShopId = Number(shopFromQuery)
        const fromQuery =
          Number.isFinite(queryShopId) && queryShopId > 0
            ? shops.find((shop) => Number(shopRowId(shop)) === queryShopId)
            : null
        const picked = fromQuery || pickDefaultShopFromList(shops)
        const sid = Number(shopRowId(picked))
        if (!Number.isFinite(sid) || sid <= 0) {
          setResolvedShopId(null)
          setShopDetails(null)
          setBootError("Create a shop before adding products.")
          return
        }
        setResolvedShopId(sid)
        const shopRes = await getShop(sid, entrepreneur_id)
        if (cancelled) return
        const shop = shopRes?.shop ?? shopRes ?? null
        setShopDetails(shop)
        const savedCategories = parseShopCategories(shop?.category)
        setCategory((current) => current || savedCategories[0] || "")
      } catch (err) {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : "Could not load shop details."
          if (isInvalidSessionMessage(message)) {
            redirectToLogin()
            return
          }
          setBootError(message)
        }
      } finally {
        if (!cancelled) setBootLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [entrepreneur_id, shopFromQuery])

  useEffect(() => {
    if (editProductId != null || !entrepreneur_id) return undefined
    try {
      const raw = window.localStorage.getItem(addProductDraftKey(entrepreneur_id))
      if (!raw) {
        setDraftReady(true)
        return undefined
      }
      const draft = JSON.parse(raw)
      if (!draft || typeof draft !== "object") {
        setDraftReady(true)
        return undefined
      }
      if (draft.productId) setProductId(String(draft.productId))
      if (typeof draft.title === "string") setTitle(draft.title)
      if (typeof draft.description === "string") setDescription(draft.description)
      if (typeof draft.category === "string" && draft.category) setCategory(draft.category)
      if (typeof draft.gender === "string") setGender(draft.gender)
      if (typeof draft.subCategory === "string") setSubCategory(draft.subCategory)
      if (typeof draft.type === "string") setType(draft.type)
      if (Array.isArray(draft.variant)) setVariant(draft.variant)
      if (typeof draft.brand === "string") setBrand(draft.brand)
      if (draft.deliveryMethods && typeof draft.deliveryMethods === "object") {
        setdeliveryMethods({
          pickup: Boolean(draft.deliveryMethods.pickup),
          delivery: Boolean(draft.deliveryMethods.delivery),
        })
      }
      if (typeof draft.bulkEnabled === "boolean") setBulkEnabled(draft.bulkEnabled)
      if (Array.isArray(draft.bulkTiers) && draft.bulkTiers.length) {
        setBulkTiers(draft.bulkTiers.map((tier, index) => normalizeBulkFormTier(tier, index)))
      }
      if (Array.isArray(draft.uploadedMedia)) setUploadedMedia(draft.uploadedMedia)
    } catch {
      // A bad draft should not block a new product.
    } finally {
      setDraftReady(true)
    }
    return undefined
  }, [editProductId, entrepreneur_id])

  useEffect(() => {
    if (!draftReady || editProductId != null || !entrepreneur_id) return undefined
    const handle = setTimeout(() => {
      const draft = {
        productId,
        title,
        description,
        category,
        gender,
        subCategory,
        type,
        variant,
        brand,
        deliveryMethods,
        bulkEnabled,
        bulkTiers,
        uploadedMedia,
      }
      const hasProgress =
        title.trim() ||
        stripHtml(description) ||
        gender ||
        subCategory ||
        type ||
        variant.length > 0 ||
        uploadedMedia.length > 0 ||
        bulkEnabled
      const key = addProductDraftKey(entrepreneur_id)
      if (!hasProgress) {
        window.localStorage.removeItem(key)
        return
      }
      window.localStorage.setItem(key, JSON.stringify(draft))
    }, 400)
    return () => clearTimeout(handle)
  }, [
    draftReady,
    editProductId,
    entrepreneur_id,
    productId,
    title,
    description,
    category,
    gender,
    subCategory,
    type,
    variant,
    brand,
    deliveryMethods,
    bulkEnabled,
    bulkTiers,
    uploadedMedia,
  ])

  useEffect(() => {
    if (!resolvedShopId || !entrepreneur_id || editProductId == null) {
      if (editProductId == null) setEditLoading(false)
      return
    }
    let cancelled = false
    setEditLoading(true)
    getProduct(resolvedShopId, editProductId, entrepreneur_id)
      .then((data) => {
        if (cancelled) return
        const product = data?.product ?? data ?? {}
        const specs = normalizeStoredSpecifications(product.specifications)
        setLoadedSpecifications(specs)
        setTitle(String(product.name ?? ""))
        setDescription(String(product.description ?? ""))
        setCategory(String(product.category ?? "").trim().toLowerCase())
        setGender(String(specs.gender ?? ""))
        setSubCategory(String(product.subcategory ?? ""))
        setType(String(product.type ?? specs.type ?? specs.product_type ?? ""))
        setBrand(String(product.brand ?? ""))
        const rows = Array.isArray(specs.variants)
          ? specs.variants.map(normalizeVariantRecord)
          : []
        setVariant(rows)
        const dm = specs.delivery_methods ?? specs.deliveryMethods
        if (dm && typeof dm === "object") {
          setdeliveryMethods({
            pickup: Boolean(dm.pickup),
            delivery: Boolean(dm.delivery),
          })
        }
        const inventoryRows = Array.isArray(data?.inventory) ? data.inventory : []
        setExistingInventoryIds(
          inventoryRows
            .map((row) => Number(row?.id ?? row?.inventory_id))
            .filter((id) => Number.isFinite(id) && id > 0),
        )
        if (inventoryRows[0]) {
          setInventory({
            qty: String(inventoryRows[0].quantity ?? ""),
            allow_backorders: Boolean(inventoryRows[0].allow_backorder),
          })
        }
        const images = Array.isArray(product.images)
          ? product.images
              .map((item) => String(item ?? "").trim())
              .filter(Boolean)
              .map((url, index) => ({
                id: `${editProductId}-img-${index}`,
                url,
                type: /\.(mp4|mov|webm)(\?|#|$)/i.test(url) ? "video" : "image",
              }))
          : []
        setUploadedMedia(images)
        const storedBulk = specs.bulk_discount
        if (storedBulk && typeof storedBulk === "object") {
          setBulkEnabled(Boolean(storedBulk.enabled))
          const tiers = Array.isArray(storedBulk.tiers) ? storedBulk.tiers : []
          if (tiers.length) {
            setBulkTiers(
              tiers.map((tier, index) =>
                normalizeBulkFormTier(
                  {
                    id: `tier_${editProductId}_${index}`,
                    minQty: String(tier.minQuantity ?? tier.minQty ?? ""),
                    totalPrice: tier.totalPrice,
                    unitPrice: tier.unitPrice,
                  },
                  index,
                ),
              ),
            )
          }
        }
        if (specs.generated_product_id) setProductId(String(specs.generated_product_id))
        else if (product.image_folder_id) setProductId(String(product.image_folder_id))
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setEditLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [editProductId, resolvedShopId, entrepreneur_id])

  function updateTitle(data) {
    setTitle(data)
    clearError("title")
  }
  function updateDescription(data) {
    setDescription(data)
  }
  const updateVariant = useCallback((data) => {
    setVariant(data)
  }, [])
  function updateShipping(data) {
    setShipping(data)
  }
  const updateInventoryCallback = useCallback((data) => {
    setInventory(data)
  }, [])

  const handleUploadMedia = useCallback(
    async (file) => {
      if (!resolvedShopId) {
        setMediaUploadError("Create a shop before adding products.")
        return
      }
      if (uploadedMedia.length >= MAX_PRODUCT_MEDIA) {
        setMediaUploadError(`You can add up to ${MAX_PRODUCT_MEDIA} photos or videos.`)
        return
      }
      try {
        setMediaUploadError("")
        setMediaBusyText("Uploading image...")
        setMediaUploading(true)
        const uploadResponse = await uploadProductImage(resolvedShopId, file, productId)
        const image = uploadResponse?.image
        const url = image?.url || image?.secure_url
        if (!url) throw new Error("Upload response missing image URL.")
        setUploadedMedia((prev) => {
          if (prev.length >= MAX_PRODUCT_MEDIA) return prev
          return [
            ...prev,
            {
              id: `${Date.now()}-${prev.length}`,
              url,
              type: String(image?.format || file.type),
            },
          ]
        })
        clearError("media")
      } catch (err) {
        setMediaUploadError(err instanceof Error ? err.message : "Upload failed.")
      } finally {
        setMediaUploading(false)
      }
    },
    [productId, resolvedShopId, uploadedMedia.length],
  )

  const handleRemoveMedia = useCallback(
    async (mediaId) => {
      const item = uploadedMedia.find((media) => media.id === mediaId)
      if (!item) return
      setMediaUploadError("")
      setMediaBusyText("Removing image...")
      setMediaUploading(true)
      const finish = () => {
        setUploadedMedia((prev) => prev.filter((media) => media.id !== mediaId))
        setMediaUploading(false)
      }
      const url = String(item.url ?? "")
      if (!url.startsWith("http") || !resolvedShopId) {
        finish()
        return
      }
      try {
        await deleteProductImage(resolvedShopId, url, item.type)
        finish()
      } catch (err) {
        setMediaUploading(false)
        setMediaUploadError(err instanceof Error ? err.message : "Could not delete the image.")
      }
    },
    [resolvedShopId, uploadedMedia],
  )

  function collectMissing(variants) {
    const missing = []
    if (title.trim().length <= 1) missing.push("Product name")
    if (!categoryKey) missing.push("Category")
    if (isGenderCategory && !gender.trim()) missing.push("Gender")
    if (!isGenderCategory && !subCategory.trim()) missing.push("Sub category")
    if (!type.trim()) missing.push("Type")
    if (uploadedMedia.length === 0) missing.push("Product image")
    if (!Array.isArray(variants) || variants.length === 0) {
      missing.push("At least one variant")
    } else if (variantListIssue(variants)) {
      missing.push("Variant options")
    } else {
      const stockTotal = variants.reduce((total, item) => total + Number(item?.stock || 0), 0)
      const pricesOk = variants.every((item) => {
        const priceLine = Array.isArray(item?.details)
          ? item.details.find((detail) => String(detail?.label ?? "").toLowerCase() === "price")
          : null
        const numeric = Number(String(priceLine?.value ?? "").replace(/[^\d.]/g, ""))
        return Number.isFinite(numeric) && numeric > 0
      })
      if (stockTotal <= 0) missing.push("Variant quantity")
      if (!pricesOk) missing.push("Variant price")
    }
    return missing
  }

  function openSaveFlow() {
    const committed = variantRef.current?.commitPendingVariant?.()
    if (committed && committed.ok === false) {
      setMissingFields(["Variant quantity", "Variant price"])
      setFillFormHintOpen(true)
      return
    }
    const nextVariants = committed?.variants ?? variant
    if (committed?.ok) setVariant(nextVariants)
    const missing = collectMissing(nextVariants)
    const discountIssue = bulkDiscountIssue(bulkEnabled, bulkTiers)
    if (discountIssue) missing.push(discountIssue)
    const descriptionText = stripHtml(description)
    if (descriptionText && !scanProductDescription(descriptionText).isAllowed) {
      missing.push("Description without contact details or links")
    }
    if (missing.length) {
      setMissingFields(missing)
      setFillFormHintOpen(true)
      return
    }
    setFillFormHintOpen(false)
    setFinaleModalOpen(true)
  }

  async function performSave() {
    if (!entrepreneur_id || !resolvedShopId) {
      setSaveError("Create a shop before adding products.")
      return
    }
    setSaveError(null)
    setSaveLoading(true)
    try {
      const descriptionText = stripHtml(description)
      const { productPayload, inventoryPayload } = buildProductCreatePayloads({
        loadedSpecifications,
        title,
        description: descriptionText,
        category: categoryKey,
        subCategory: isGenderCategory ? type : subCategory,
        type,
        gender,
        brand,
        tags: [],
        savedVariants: variant,
        allowPickup: deliveryMethods.pickup,
        allowDelivery: deliveryMethods.delivery,
        price: derivedPrice,
        continueSelling: Boolean(inventory?.allow_backorders),
      })
      productPayload.specifications = {
        ...(productPayload.specifications ?? {}),
        generated_product_id: productId,
        fragile: Boolean(shipping?.fragile),
        bulk_discount: bulkEnabled
          ? {
              enabled: true,
              tiers: bulkTiers.map((tier) => {
                const minQuantity = Number(String(tier.minQty).replace(/[^\d]/g, ""))
                const unitPrice = resolveBulkUnitPrice(tier)
                return {
                  minQuantity,
                  totalPrice: Math.round(unitPrice * minQuantity * 100) / 100,
                }
              }),
            }
          : { enabled: false, tiers: [] },
      }
      productPayload.images = uploadedMedia.map((item) => item.url)
      const firstImage = uploadedMedia.find((item) => {
        const url = String(item?.url ?? "")
        const mediaType = String(item?.type ?? "").toLowerCase()
        if (mediaType.startsWith("image") || mediaType === "image") return true
        if (mediaType.startsWith("video") || mediaType === "video") return false
        return /\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i.test(url)
      })
      productPayload.thumbnail_url = firstImage?.url || uploadedMedia[0]?.url || null
      productPayload.image_folder_id = productId
      const weightNum = Number(String(shipping?.weight ?? "").replace(/,/g, ""))
      productPayload.weight = Number.isFinite(weightNum) && weightNum > 0 ? weightNum : null
      productPayload.dimensions = {
        length: Number(String(shipping?.length ?? "").replace(/,/g, "")) || 0,
        width: Number(String(shipping?.width ?? "").replace(/,/g, "")) || 0,
        height: Number(String(shipping?.height ?? "").replace(/,/g, "")) || 0,
      }

      if (editProductId != null) {
        const result = await updateProduct(resolvedShopId, editProductId, entrepreneur_id, productPayload)
        const rawProduct = result?.product ?? result ?? {}
        const updatedProductId = rawProduct.id ?? rawProduct.product_id ?? editProductId
        const returnedInventory = Array.isArray(result?.inventory) ? result.inventory : []
        const inventoryIds = [
          ...existingInventoryIds,
          ...returnedInventory
            .map((row) => Number(row?.id ?? row?.inventory_id))
            .filter((id) => Number.isFinite(id) && id > 0),
        ]
        await Promise.all(
          [...new Set(inventoryIds)].map((inventoryId) =>
            deleteInventory(resolvedShopId, Number(updatedProductId), inventoryId, entrepreneur_id),
          ),
        )
        await createInventory(resolvedShopId, Number(updatedProductId), entrepreneur_id, inventoryPayload)
      } else {
        const data = await createProduct(resolvedShopId, entrepreneur_id, productPayload)
        const createdProductId = Number(data?.product?.id ?? data?.product?.product_id)
        if (!Number.isFinite(createdProductId) || createdProductId <= 0) {
          throw new Error("Invalid response from server (missing product id).")
        }
        await createInventory(resolvedShopId, createdProductId, entrepreneur_id, inventoryPayload)
        window.localStorage.removeItem(addProductDraftKey(entrepreneur_id))
      }
      setFinaleModalOpen(false)
      router.push("/entrepreneur/product")
    } catch (err) {
      setSaveError(err?.message || "Failed to save product.")
    } finally {
      setSaveLoading(false)
    }
  }

  useEffect(() => {
    if (screenWidth <= 480) {
      const content = document.querySelector(".entrepreneur-content")
      if (content) content.style.padding = "5px"
    }
  }, [screenWidth])

  if (bootLoading || editLoading) {
    return <EntrepreneurLoadingBackdrop text={editProductId ? "Loading product..." : "Loading..."} />
  }

  return (
    <>
      {mediaUploading || saveLoading ? (
        <EntrepreneurLoadingBackdrop
          text={
            mediaUploading
              ? mediaBusyText
              : editProductId
                ? "Updating product..."
                : "Saving product..."
          }
        />
      ) : null}
      <br />
      {bootError ? (
        <p style={{ color: "#b91c1c", padding: "0 12px" }}>{bootError}</p>
      ) : null}
      <div className="product-cnt" id="product-cnt">
        <section>
          <div className="product-details" style={{ width: "100%", borderRadius: "5px" }}>
            <Title updateTitle={updateTitle} editValue={title} error={errors.title} />
            <Description editValue={description} updateDescription={updateDescription} />
            <Image
              imgList={uploadedMedia}
              onUploadNew={handleUploadMedia}
              onRemove={handleRemoveMedia}
              uploading={mediaUploading}
              error={mediaUploadError || errors.media}
              maxMedia={MAX_PRODUCT_MEDIA}
            />
            <div className="product-category">
              <div
                className="input-cnt"
                style={{
                  flexDirection: "column",
                  width: "100%",
                  justifyContent: "flex-start",
                  alignItems: "flex-start",
                }}
              >
                <label htmlFor="">Category</label>
                <select
                  name=""
                  id=""
                  value={categoryKey}
                  style={{ textTransform: "capitalize" }}
                  onChange={(e) => {
                    const value = e.target.value
                    setCategory(value)
                    clearError("category")
                    setSubCategory("")
                    setType("")
                    setGender("")
                    clearError("subCategory")
                    clearError("gender")
                    clearError("type")
                  }}
                >
                  <option value="">Select a category</option>
                  {productCategoryOptions.map((categoryOpt) => (
                    <option key={categoryOpt} value={categoryOpt}>
                      {formatMvpCategoryLabel(categoryOpt)}
                    </option>
                  ))}
                </select>
                <small style={{ color: "#727272" }}>
                  These are the categories selected for this shop.
                </small>
                <div className="err-mssg">{errors.category || ""}</div>
              </div>
              <br />
              {isGenderCategory ? (
                <div
                  className="input-cnt"
                  style={{
                    flexDirection: "column",
                    width: "100%",
                    justifyContent: "flex-start",
                    alignItems: "flex-start",
                  }}
                >
                  <label htmlFor="">Gender</label>
                  <select
                    name=""
                    id=""
                    value={gender}
                    style={{ textTransform: "capitalize" }}
                    onChange={(e) => {
                      setGender(e.target.value)
                      setType("")
                      clearError("gender")
                    }}
                  >
                    <option value="">Select gender</option>
                    {genderOptions.map((genderOpt) => (
                      <option key={genderOpt} value={genderOpt}>
                        {genderOpt}
                      </option>
                    ))}
                  </select>
                  <div className="err-mssg">{errors.gender || ""}</div>
                </div>
              ) : null}
            </div>
          </div>

          {categoryKey ? (
            <div
              className="product-attribute"
              style={{ width: "100%", marginBottom: "10px", borderRadius: "5px" }}
            >
              <Attribute
                typeList={typeOptions}
                sub_categories={subCategories}
                category={categoryKey}
                sub_category={subCategory}
                type={type}
                updateSubCategory={(data) => {
                  setSubCategory(data)
                  setType("")
                  clearError("subCategory")
                }}
                updateType={(data) => {
                  setType(data)
                  if (isGenderCategory) setSubCategory(data)
                  clearError("type")
                }}
                errors={errors}
                hideSubCategory={isGenderCategory}
                showType
              />
            </div>
          ) : null}

          <div style={{ width: "100%" }}>
            <Variant
              ref={variantRef}
              category={categoryKey}
              subCategory={subCategory}
              type={type}
              categoryVariantFields={categoryVariantFields}
              updateVariant={updateVariant}
              savedVariantsData={variant}
            />
          </div>

          <div style={{ width: "100%" }}>
            <Price
              updatePrice={() => {}}
              error={errors.price}
              defaultPrice={derivedPrice}
              readOnly
              hint="Price comes from the variants you add."
            />
          </div>

          <div className="product-bulk">
            <h6 style={{ color: "#727272" }}>Bulk discount (Optional)</h6>
            <hr />
            <div
              className="input-cnt"
              style={{ alignItems: "center", width: "100%", display: "flex", flexDirection: "row" }}
            >
              <input
                style={{ width: "15px", height: "15px", border: "1px solid #727272" }}
                type="checkbox"
                checked={bulkEnabled}
                onChange={(e) => setBulkEnabled(e.target.checked)}
              />
              &nbsp;&nbsp;
              <label style={{ margin: "-8px 0 0 0", height: "15px" }}>
                <small>Offer a lower price when buyers purchase more</small>
              </label>
            </div>
            {bulkEnabled
              ? bulkTiers.map((tier, index) => (
                  <div className="bulk-tier" key={tier.id}>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="Min qty"
                      value={tier.minQty}
                      onChange={(e) => {
                        const value = e.target.value.replace(/[^\d]/g, "")
                        setBulkTiers((prev) =>
                          prev.map((row, rowIndex) =>
                            rowIndex === index ? { ...row, minQty: value } : row,
                          ),
                        )
                      }}
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="Price per item"
                      value={tier.unitPrice}
                      onChange={(e) => {
                        const value = e.target.value.replace(/[^\d.]/g, "")
                        setBulkTiers((prev) =>
                          prev.map((row, rowIndex) =>
                            rowIndex === index ? { ...row, unitPrice: value } : row,
                          ),
                        )
                      }}
                    />
                  </div>
                ))
              : null}
            {bulkEnabled ? (
              <button
                type="button"
                onClick={() => setBulkTiers((prev) => [...prev, newBulkTier(prev.length + 2)])}
                style={{
                  background: "#000",
                  color: "#fff",
                  border: "none",
                  borderRadius: 5,
                  padding: "6px 10px",
                  height: "auto",
                }}
              >
                Add tier
              </button>
            ) : null}
          </div>

          <div className="product-inventory">
            <Inventory
              updateInventory={updateInventoryCallback}
              error={errors.quantity}
              useVariantQuantity={hasVariants}
              variantQuantity={variantStockTotal}
              defaultQuantity={inventory?.qty}
              defaultAllowBackorders={inventory?.allow_backorders}
            />
          </div>

          <div className="product-shipping">
            <Shipping updateShipping={updateShipping} />
          </div>
        </section>

        {screenWidth >= VARIANT_INLINE_MIN_WIDTH ? (
          <section>
            <div className="product-publication" style={{ width: "100%" }}>
              <h6 style={{ color: "#727272" }}>Product Status</h6>
              <div
                className="input-cnt"
                style={{
                  flexDirection: "column",
                  width: "100%",
                  justifyContent: "flex-start",
                  alignItems: "flex-start",
                }}
              >
                <label htmlFor="" style={{ color: "#727272" }}>
                  <small>Status</small>
                </label>
                <select name="" id="" style={{ padding: "5px", outline: "none", color: "#727272" }} value="active" disabled>
                  <option value="active">Active</option>
                </select>
                <div className="err-mssg"></div>
              </div>
              {saveError ? (
                <div className="err-mssg" style={{ marginBottom: 8 }}>
                  {saveError}
                </div>
              ) : null}
              <button
                style={{
                  height: "40px",
                  width: "100px",
                  borderRadius: "5px",
                  background: "#000",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                  cursor: saveLoading || mediaUploading ? "not-allowed" : "pointer",
                  opacity: saveLoading || mediaUploading ? 0.7 : 1,
                  position: "absolute",
                  bottom: "20px",
                  right: "10px",
                }}
                onClick={openSaveFlow}
                disabled={saveLoading || mediaUploading}
              >
                {saveLoading ? (editProductId ? "Updating…" : "Saving…") : editProductId ? "Update" : "Save"}
              </button>
            </div>

            <br />

            <div className="product-org-cnt" style={{ width: "100%" }}>
              <h6 style={{ color: "#727272" }}>Product organization</h6>
              <div
                className="input-cnt"
                style={{
                  flexDirection: "column",
                  width: "100%",
                  justifyContent: "flex-start",
                  alignItems: "flex-start",
                }}
              >
                <label htmlFor="" style={{ color: "#727272" }}>
                  <small>Brand Name (Manufacturer Name)</small>
                </label>
                <input
                  style={{ width: "100%", border: "1px solid #727272" }}
                  value={brand}
                  onInput={(e) => setBrand(e.target.value)}
                  type="text"
                  name=""
                  id=""
                />
              </div>
            </div>

            <br />

            <div className="product-publication" style={{ height: "fit-content" }}>
              <h6 style={{ color: "#727272", marginBottom: "20px" }}>Delivery Methods</h6>
              <div
                className="input-cnt"
                style={{
                  flexDirection: "row",
                  width: "100%",
                  justifyContent: "flex-start",
                  alignItems: "flex-start",
                  height: "fit-content",
                  marginBottom: "20px",
                }}
              >
                <input
                  style={{ width: "15px", border: "1px solid #727272", height: "15px" }}
                  type="checkbox"
                  checked={deliveryMethods.pickup}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setdeliveryMethods((prev) => ({ ...prev, pickup: checked }))
                  }}
                />
                &nbsp;
                <label style={{ margin: "-4px 0 0 0", height: "fit-content", lineHeight: "20px", color: "#727272" }}>
                  <small>Allow customers to pick up orders from your location</small>
                </label>
              </div>
              <div
                className="input-cnt"
                style={{
                  flexDirection: "row",
                  width: "100%",
                  justifyContent: "flex-start",
                  alignItems: "flex-start",
                  height: "fit-content",
                }}
              >
                <input
                  style={{ width: "15px", border: "1px solid #727272", height: "15px" }}
                  checked={deliveryMethods.delivery}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setdeliveryMethods((prev) => ({ ...prev, delivery: checked }))
                  }}
                  type="checkbox"
                />
                &nbsp;
                <label style={{ margin: "-4px 0 0 0", height: "fit-content", lineHeight: "20px", color: "#727272" }}>
                  <small>Deliver orders to the customer&apos;s address</small>
                </label>
              </div>
            </div>
          </section>
        ) : null}

        {screenWidth > 0 && screenWidth < VARIANT_INLINE_MIN_WIDTH ? (
          <SaveBtn onClick={openSaveFlow} disabled={mediaUploading} label="Save" />
        ) : null}

        <FillFormHintModal
          open={fillFormHintOpen}
          onClose={() => setFillFormHintOpen(false)}
          missingFields={missingFields}
        />

        <SubmissionFinaleModal
          open={finaleModalOpen}
          onClose={() => {
            if (!saveLoading) setFinaleModalOpen(false)
          }}
          brand={brand}
          onBrandChange={setBrand}
          deliveryMethods={deliveryMethods}
          onDeliveryMethodsChange={setdeliveryMethods}
          errors={errors}
          clearError={clearError}
          onContinue={performSave}
          saveLoading={saveLoading}
          editLoading={editLoading}
          saveError={saveError}
          isEdit={Boolean(editProductId)}
          hideBrand
        />
      </div>
    </>
  )
}
