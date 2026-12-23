import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import Select from 'react-select'
import './style.css'
import ui_image from '../../../../svgs/add-circle-svgrepo-com (3).svg'
import colors from '../../../../json/color.json'
import Image from "next/image";
import { formatMvpCategoryLabel } from '../../../../lib/mvpCategory'

const colorOptions = colors.map(({ name, code }) => ({
  value: name.toLowerCase(),
  label: name,
  color: code,
}))

const SIZE_TYPE_OPTIONS = [
  {
    key: 'shoes',
    label: 'Shoe sizes',
    options: Array.from({ length: 25 }, (_, index) => String(index + 36)),
  },
  {
    key: 'clothing',
    label: 'Clothing sizes',
    options: ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'],
  },
  {
    key: 'food',
    label: 'Food sizes',
    options: ['Small', 'Medium', 'Large'],
  },
  {
    key: 'default',
    label: 'General sizes',
    options: ['One Size', 'Small', 'Medium', 'Large', 'Extra Large'],
  },
]

const CLOTHING_SUBTYPE_OPTIONS = [
  {
    key: 'trousers',
    label: 'Trousers',
    options: Array.from({ length: 23 }, (_, index) => String(index + 28)),
  },
  {
    key: 'shorts',
    label: 'Shorts',
    options: Array.from({ length: 23 }, (_, index) => String(index + 28)),
  },
  {
    key: 'shirt',
    label: 'Shirt',
    options: ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'],
  },
  {
    key: 'gown',
    label: 'Gown',
    options: ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'],
  },
  {
    key: 'skirt',
    label: 'Skirt',
    options: ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'],
  },
]

const MATERIAL_OPTIONS = {
  clothing: [
    'Cotton',
    'Polyester',
    'Wool',
    'Linen',
    'Denim',
    'Silk',
  ],
  shoes: [
    'Leather',
    'Canvas',
    'Mesh',
    'Rubber',
    'Suede',
  ],
  food: [
    'Bottle',
    'Can',
    'Box',
    'Pack',
    'Plate',
  ],
  default: [
    'Cotton',
    'Polyester',
    'Leather',
    'Plastic',
    'Paper',
  ],
}

function formatOptionLabel({ label, color }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      <span
        style={{
          width: '14px',
          height: '14px',
          borderRadius: '50%',
          backgroundColor: color,
          border: '1px solid #ccc',
        }}
      />
      {label}
    </div>
  )
}

const getSizeTypeConfig = (sizeTypeKey) =>
  SIZE_TYPE_OPTIONS.find((item) => item.key === sizeTypeKey) ??
  SIZE_TYPE_OPTIONS.find((item) => item.key === 'default')

const getClothingSubtypeConfig = (subTypeKey) =>
  CLOTHING_SUBTYPE_OPTIONS.find((item) => item.key === subTypeKey) ?? null

const resolveSizeOptions = ({ category = '', subCategory = '', type = '' }) => {
  const labels = [type, subCategory, category]
    .filter(Boolean)
    .map((value) => value.toLowerCase())

  const matches = (keywords) =>
    labels.some((label) => keywords.some((keyword) => label.includes(keyword)))

  if (
    matches([
      'shoe',
      'shoes',
      'sneaker',
      'sneakers',
      'boot',
      'boots',
      'sandal',
      'sandals',
      'slipper',
      'slippers',
      'foot wear',
      'footwear',
      'palms',
      'cotina',
    ])
  ) {
    return {
      key: 'shoes',
      label: 'Shoe sizes',
      options: getSizeTypeConfig('shoes').options,
    }
  }

  if (
    matches([
      'pizza',
      'shawarma',
      'sharwarma',
      'sharwama',
      'burger',
      'food',
      'meal',
      'snack',
      'snacks',
      'drink',
      'drinks',
      'beverage',
      'beverages',
    ])
  ) {
    return {
      key: 'food',
      label: 'Food sizes',
      options: getSizeTypeConfig('food').options,
    }
  }

  if (
    matches([
      'cloth',
      'clothing',
      'skirt',
      'gown',
      'dress',
      'top',
      'trouser',
      'trousees',
      'underwear',
      'sports-wear',
      'swim-suit',
      'shirt',
      't-shirt',
      'jacket',
      'hoodie',
    ])
  ) {
    return {
      key: 'clothing',
      label: 'Clothing sizes',
      options: getSizeTypeConfig('clothing').options,
    }
  }

  return {
    key: 'default',
    label: 'General sizes',
    options: getSizeTypeConfig('default').options,
  }
}

const resolveClothingSubType = ({ category = '', subCategory = '', type = '' }) => {
  const labels = [type, subCategory, category]
    .filter(Boolean)
    .map((value) => value.toLowerCase())

  const matches = (keywords) =>
    labels.some((label) => keywords.some((keyword) => label.includes(keyword)))

  if (matches(['trouser', 'trousees', 'pants'])) {
    return 'trousers'
  }

  if (matches(['short', 'shorts', 'nicker'])) {
    return 'shorts'
  }

  if (matches(['shirt', 't-shirt', 'top', 'hoodie', 'jacket'])) {
    return 'shirt'
  }

  if (matches(['gown', 'dress'])) {
    return 'gown'
  }

  if (matches(['skirt'])) {
    return 'skirt'
  }

  return ''
}

const toSelectOptions = (items) =>
  items.map((item) => ({
    value: item.toLowerCase(),
    label: item,
  }))

const priceFormatter = new Intl.NumberFormat('en-NG')

const formatPriceInput = (value) => {
  const normalizedValue = value.replace(/,/g, '').replace(/[^\d.]/g, '')

  if (!normalizedValue) {
    return ''
  }

  const [integerPart = '', decimalPart] = normalizedValue.split('.')
  const formattedInteger = integerPart
    ? priceFormatter.format(Number(integerPart))
    : '0'

  return decimalPart !== undefined
    ? `${formattedInteger}.${decimalPart}`
    : formattedInteger
}

const createEmptyVariantState = (fieldKeys = []) => {
  const state = {
    price: '',
    stock: '',
  }
  for (const key of fieldKeys) {
    state[key] = null
  }
  return state
}

const colorOptionForValue = (raw) => {
  const label = String(raw ?? '').trim()
  const match = colorOptions.find(
    (item) =>
      item.label.toLowerCase() === label.toLowerCase() ||
      item.value === label.toLowerCase(),
  )
  return match || { value: label.toLowerCase(), label, color: '#CCCCCC' }
}

const optionsForCategoryField = (fieldKey, values) => {
  const isColor = String(fieldKey).trim().toLowerCase() === 'color'
  return (Array.isArray(values) ? values : []).map((item) => {
    const label = String(item ?? '').trim()
    if (isColor) return colorOptionForValue(label)
    return { value: label, label }
  })
}

const buildVariantSnapshot = (variantValues, fieldEntries) => {
  const details = []
  for (const [fieldKey] of fieldEntries) {
    const selected = variantValues[fieldKey]
    const value =
      selected && typeof selected === 'object'
        ? String(selected.label ?? selected.value ?? '').trim()
        : String(selected ?? '').trim()
    if (!value) continue
    details.push({
      label: formatMvpCategoryLabel(fieldKey) || fieldKey,
      value,
    })
  }
  if (variantValues.price) details.push({ label: 'Price', value: `₦${variantValues.price}` })
  if (variantValues.stock) details.push({ label: 'Stock', value: variantValues.stock })
  return details
}

const Variant = forwardRef(function Variant({
  // updateVariantFloater,
  updateVariant,
  category = '',
  subCategory = '',
  type = '',
  categoryVariantFields = {},
  /** Rows from parent (create + edit load); synced as-is */
  savedVariantsData,
}, ref) {
  const fieldEntries = useMemo(
    () =>
      Object.entries(categoryVariantFields ?? {}).filter(
        ([, options]) => Array.isArray(options) && options.length > 0,
      ),
    [categoryVariantFields],
  )
  const fieldKeys = useMemo(() => fieldEntries.map(([key]) => key), [fieldEntries])
  const variantFields = fieldEntries.map(([fieldKey, fieldOptions]) => {
    const label = formatMvpCategoryLabel(fieldKey) || fieldKey
    const isColor = String(fieldKey).trim().toLowerCase() === 'color'
    return {
      key: fieldKey,
      label,
      options: optionsForCategoryField(fieldKey, fieldOptions),
      placeholder: `Select a ${label.toLowerCase()}`,
      formatOptionLabel: isColor ? formatOptionLabel : undefined,
    }
  })

  const [selectedVariants, setSelectedVariants] = useState(() => createEmptyVariantState(fieldKeys))
  const [savedVariants, setSavedVariants] = useState([]);
  const [variantError, setVariantError] = useState('')
  const lastIncomingVariantsJson = useRef(null)
  const lastFieldKeysJson = useRef('')

  useEffect(() => {
    const serialized = JSON.stringify(fieldKeys)
    if (lastFieldKeysJson.current === serialized) return
    lastFieldKeysJson.current = serialized
    setSelectedVariants(createEmptyVariantState(fieldKeys))
    setVariantError('')
  }, [fieldKeys])

  useEffect(() => {
    if (savedVariantsData === undefined) return
    const rows = Array.isArray(savedVariantsData) ? savedVariantsData : []
    const serialized = JSON.stringify(rows)
    if (lastIncomingVariantsJson.current === serialized) return
    lastIncomingVariantsJson.current = serialized
    setSavedVariants(
      rows.map((row, index) => ({
        ...row,
        id:
          row?.id != null && String(row.id) !== ''
            ? row.id
            : `variant-${index}`,
        stock: Number(row?.stock ?? 0),
        details: Array.isArray(row?.details) ? row.details : [],
      }))
    )
  }, [savedVariantsData])

  useEffect(() => {
    updateVariant(savedVariants);
  }, [savedVariants, updateVariant]);

  const handleVariantChange = (field, value) => {
    setSelectedVariants((prev) => ({
      ...prev,
      [field]: value,
    }))
  }

  const handlePriceChange = (event) => {
    setSelectedVariants((prev) => ({
      ...prev,
      price: formatPriceInput(event.target.value),
    }))
    setVariantError('')
  }

  const handleStockChange = (event) => {
    const value = event.target.value.replace(/,/g, '')

    if (value === '' || /^\d+$/.test(value)) {
      setSelectedVariants((prev) => ({
        ...prev,
        stock: value,
      }))
      setVariantError('')
    }
  }

  const handleResetVariants = () => {
    setSelectedVariants(createEmptyVariantState(fieldKeys))
    setVariantError('')
  }

  const canAddVariant = (() => {
    const stockStr = String(selectedVariants.stock ?? '').trim()
    const stockOk = stockStr !== '' && /^\d+$/.test(stockStr) && Number(stockStr) > 0
    const priceRaw = String(selectedVariants.price ?? '').replace(/,/g, '').replace(/[^\d.]/g, '')
    const priceNum = Number(priceRaw)
    const priceOk = priceRaw !== '' && !Number.isNaN(priceNum) && priceNum > 0
    return stockOk && priceOk
  })()

  const hasVariantDetails = Object.values(selectedVariants).some((value) => {
    if (typeof value === 'string') {
      return value.trim() !== ''
    }

    return value !== null
  })

  const priceNumber = () =>
    Number(String(selectedVariants.price ?? '').replace(/,/g, '').replace(/[^\d.]/g, ''))

  const commitPendingVariant = () => {
    const hasPending = Object.values(selectedVariants).some((value) => {
      if (typeof value === 'string') return value.trim() !== ''
      return value !== null
    })
    if (!hasPending) {
      return { ok: true, variants: savedVariants }
    }
    if (!selectedVariants.stock || Number(selectedVariants.stock) <= 0) {
      const error = 'Enter a stock quantity greater than 0.'
      setVariantError(error)
      return { ok: false, error, variants: savedVariants }
    }
    if (!selectedVariants.price || !(priceNumber() > 0)) {
      const error = 'Enter a variant price greater than 0.'
      setVariantError(error)
      return { ok: false, error, variants: savedVariants }
    }
    const snapshot = buildVariantSnapshot(selectedVariants, fieldEntries)
    const next = [
      ...savedVariants,
      {
        id: `${Date.now()}-${savedVariants.length}`,
        details: snapshot,
        stock: Number(selectedVariants.stock),
      },
    ]
    setSavedVariants(next)
    setSelectedVariants(createEmptyVariantState(fieldKeys))
    setVariantError('')
    return { ok: true, variants: next }
  }

  useImperativeHandle(ref, () => ({
    commitPendingVariant,
  }))

  const handleSaveVariant = () => {
    commitPendingVariant()
  }

  const handleDeleteVariant = (variantId) => {
    setSavedVariants((prev) => prev.filter((item) => item.id !== variantId))
  }

  return (
    <div className="product-variant">
      <h6 style={{ color: '#727272' }}>Options (Variant)</h6>
      <hr />

      <button
        className="variant-btn"
        // onClick={() => updateVariantFloater(true)}
        style={{
          color: '#727272',
          background: '#fff',
          padding: '5px',
          height: 'auto',
          fontSize: 'small',
          borderRadius: '5px',
        }}
      >
        <span>
          <Image
            src={ui_image}
            style={{ height: '20px', width: '20px', borderRadius: '10px' }}
            alt=""
          />
        </span>
        &nbsp;
        &nbsp;
        <span>Add options like color or size.</span>
      </button>
      <p style={{ color: '#727272', fontSize: 'small', margin: '8px 0 0' }}>
        Quantity and variant price are required. Other options from this category are optional.
      </p>

      <div className="product-variant-cnt">
        {variantFields.map(
          ({ key, label, options, placeholder, formatOptionLabel: optionFormatter }) => (
            <div className="input-cnt" key={key}>
              <label htmlFor="">{label}</label>
              <Select
                options={options}
                value={selectedVariants[key]}
                onChange={(value) => handleVariantChange(key, value)}
                formatOptionLabel={optionFormatter}
                placeholder={placeholder}
              />
            </div>
          )
        )}
        <div className="input-cnt">
          <label htmlFor="variant-stock">Quantity</label>
          <input
            id="variant-stock"
            type="text"
            style={{
              width: '100%',
              border: '1px solid rgb(202, 202, 202)',
              padding: '12px 10px',
              background: 'transparent',
            }}
            inputMode="numeric"
            autoComplete="off"
            placeholder="Enter variant quantity"
            value={selectedVariants.stock}
            onChange={handleStockChange}
          />
        </div>

        <div className="input-cnt">
          <label htmlFor="variant-price">Variant price</label>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              width: '100%',
              border: '1px solid #d0d5dd',
              borderRadius: '6px',
              padding: '0 12px',
              background: '#fff',
            }}
          >
            <span style={{ color: '#667085', fontWeight: 600 }}>₦</span>
            <input
              id="variant-price"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="Enter variant price"
              value={selectedVariants.price}
              onChange={handlePriceChange}
              style={{
                width: '100%',
                border: 'none',
                outline: 'none',
                padding: '12px 0',
                background: 'transparent',
              }}
            />
          </div>
        </div>
       


        <div className="err-mssg">{variantError || ""}</div>

        <div className="variant-actions">
          <button
            type="button"
            className="variant-action-btn variant-action-btn-primary"
            disabled={!canAddVariant}
            onClick={handleSaveVariant}
          >
            Add variant
          </button>
          <button
            type="button"
            className="variant-action-btn variant-action-btn-secondary"
            onClick={handleResetVariants}
          >
            Clear fields
          </button>
        </div>

        {savedVariants.length > 0 && (
          <div className="saved-variants">
            {savedVariants.map((variant, index) => (
              <div className="saved-variant-card" key={variant.id}>
                <div className="saved-variant-card-top">
                  <h6>Variant {index + 1}</h6>
                  <button
                    type="button"
                    className="saved-variant-delete-btn"
                    onClick={() => handleDeleteVariant(variant.id)}
                  >
                    Delete
                  </button>
                </div>

                <div className="saved-variant-details">
                  {variant.details.map((detail) => (
                    <div className="saved-variant-detail" key={`${variant.id}-${detail.label}`}>
                      <span className="saved-variant-label">{detail.label}</span>
                      <span className="saved-variant-value">{detail.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
})

export default Variant