import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSelector } from 'react-redux';
import { launchImageLibrary } from 'react-native-image-picker';
import {
  fetchOwnerShops,
  fetchShopDetails,
  uploadProductImage,
  deleteProductImage,
} from '../../api/shop';
import {
  createInventory,
  createProduct,
  deleteInventory,
  getProduct,
  updateProduct,
} from '../../api/product';
import { useProfile } from '../../context/ProfileContext';
import { scanMessage } from '../../moderation/messageModeration';
import {
  selectCategoryTree,
  selectCategoriesState,
} from '../../../redux/categoriesSlice';
import colorJson from '../../json/color.json';
import mvpCategoryData from '../../json/mvp_category.json';
import {
  buildMvpCategoryFilters,
  formatMvpCategoryLabel,
  getGenderDrivenTypeOptions,
  categoryRowUsesGender,
  isGenderDrivenCategory,
  mvpCategoryRootKeys,
} from '../../utils/mvpCategory';
import { parseShopCategories } from '../../utils/shopCategories';
import {
  buildColorOptionsFromJson,
  buildVariantSnapshot,
  formatPriceInput,
  getClothingSubtypeConfig,
  materialStringsForSizeKey,
  resolveClothingSubType,
  resolveSizeOptions,
} from '../../utils/variantOptions';
import {
  buildProductCreatePayloads,
  getVariantPriceRange,
} from '../../utils/vendorProductPayload';

const GENDER_OPTIONS = ['male', 'female', 'unisex'];

const MAX_PRODUCT_MEDIA = 6;

/** @template T @param {T[]} arr @param {number} size @returns {T[][]} */
function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

function normalizeStoredSpecifications(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function normalizeVariantRecord(rawVariant, index) {
  const details = Array.isArray(rawVariant?.details)
    ? rawVariant.details
        .filter(Boolean)
        .map(detail => ({
          label: String(detail?.label ?? '').trim(),
          value: String(detail?.value ?? '').trim(),
        }))
        .filter(detail => detail.label && detail.value)
    : [];
  const stockValue = Number(rawVariant?.stock ?? rawVariant?.quantity ?? 0);

  return {
    id: String(rawVariant?.id ?? `saved-variant-${index}`),
    details,
    stock: Number.isFinite(stockValue) ? stockValue : 0,
  };
}

const PRICE_STOCK_LABELS = new Set(['price', 'stock', 'quantity', 'qty']);

function variantPriceNumber(variant) {
  const details = Array.isArray(variant?.details) ? variant.details : [];
  const priceLine = details.find(
    detail => String(detail?.label ?? '').trim().toLowerCase() === 'price',
  );
  const numeric = Number(
    String(priceLine?.value ?? '')
      .replace(/[^\d.]/g, '')
      .replace(/\.(?=.*\.)/g, ''),
  );
  return Number.isFinite(numeric) ? numeric : NaN;
}

function optionalVariantSignature(variant) {
  const details = Array.isArray(variant?.details) ? variant.details : [];
  return details
    .filter(detail => {
      const label = String(detail?.label ?? '').trim().toLowerCase();
      const value = String(detail?.value ?? '').trim();
      return Boolean(label) && Boolean(value) && !PRICE_STOCK_LABELS.has(label);
    })
    .map(detail => {
      const label = String(detail.label).trim().toLowerCase();
      const value = String(detail.value).trim().toLowerCase();
      return `${label}=${value}`;
    })
    .sort()
    .join('|');
}

function variantListIssue(variants) {
  if (!Array.isArray(variants) || variants.length <= 1) return '';
  const prices = variants.map(variantPriceNumber);
  if (prices.some(price => !Number.isFinite(price) || price <= 0)) {
    return 'Each variant must have a price greater than 0.';
  }
  if (new Set(prices.map(price => String(price))).size !== prices.length) {
    return 'Each variant must have a different price.';
  }
  const signatures = variants.map(optionalVariantSignature).filter(Boolean);
  if (new Set(signatures).size !== signatures.length) {
    return 'Variants that include an optional option must differ in at least one of those options, such as color, size, or material.';
  }
  return '';
}

function newBulkTier(minQty = 2) {
  return {
    id: `tier_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    minQty: String(minQty),
    // Discounted price per item — pack total is computed as unitPrice × minQty on save.
    unitPrice: '',
  };
}

function tierQtyTooLow(tier) {
  const digits = String(tier?.minQty ?? '').replace(/[^\d]/g, '');
  return digits !== '' && Number(digits) < 2;
}

/** Form tiers use unitPrice; older drafts may still have totalPrice. */
function resolveBulkUnitPrice(tier) {
  const qty = Number(String(tier?.minQty ?? '').replace(/[^\d]/g, ''));
  const unit = Number(String(tier?.unitPrice ?? '').replace(/[^\d.]/g, ''));
  if (Number.isFinite(unit) && unit > 0) return unit;
  const total = Number(String(tier?.totalPrice ?? '').replace(/[^\d.]/g, ''));
  if (Number.isFinite(total) && total > 0 && Number.isFinite(qty) && qty > 0) {
    return total / qty;
  }
  return NaN;
}

function normalizeBulkFormTier(tier, index = 0) {
  const minQty = String(tier?.minQty ?? tier?.minQuantity ?? '');
  const qty = Number(String(minQty).replace(/[^\d]/g, ''));
  let unitPrice = String(tier?.unitPrice ?? '').trim();
  if (!unitPrice && tier?.totalPrice != null && qty > 0) {
    const total = Number(String(tier.totalPrice).replace(/[^\d.]/g, ''));
    if (Number.isFinite(total) && total > 0) {
      unitPrice = String(Math.round((total / qty) * 100) / 100);
    }
  }
  return {
    id: tier?.id || `tier_${Date.now()}_${index}`,
    minQty,
    unitPrice,
  };
}

function bulkDiscountIssue(enabled, tiers) {
  if (!enabled) return '';
  const parsed = tiers.map(tier => ({
    minQty: Number(String(tier.minQty).replace(/[^\d]/g, '')),
    unitPrice: resolveBulkUnitPrice(tier),
  }));
  if (parsed.some(tier => !Number.isFinite(tier.minQty) || tier.minQty < 2)) {
    return 'Bulk purchase must start from 2.';
  }
  if (parsed.some(tier => !Number.isFinite(tier.unitPrice) || tier.unitPrice <= 0)) {
    return 'Each bulk tier needs a discounted price per item greater than 0.';
  }
  const quantities = parsed.map(tier => tier.minQty);
  if (new Set(quantities).size !== quantities.length) {
    return 'Bulk tiers must use different minimum quantities.';
  }
  const ordered = [...parsed].sort((a, b) => a.minQty - b.minQty);
  for (let i = 1; i < ordered.length; i += 1) {
    if (ordered[i].unitPrice >= ordered[i - 1].unitPrice) {
      return 'A higher quantity tier must cost less per item than the tier below it.';
    }
  }
  return '';
}

function formatBulkNaira(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value)) return '';
  return `₦${Math.round(value).toLocaleString('en-NG')}`;
}

const ADD_PRODUCT_DRAFT_KEY = 'deedyte_add_product_draft';

function addProductDraftKey(userId) {
  return `${ADD_PRODUCT_DRAFT_KEY}:${userId}`;
}

const VARIANT_FORM_WARNING =
  'Please fill in the variant form. Color, size, stock (greater than 0), and variant price are all required.';

/**
 * Create product flow (nested under Products tab stack).
 */
export default function VendorCreateProductScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const { user } = useProfile();
  const reduxCategoryKeys = useSelector(selectCategoryTree);
  const reduxCategoryState = useSelector(selectCategoriesState);
  const [resolvedShopId, setResolvedShopId] = useState(
    /** @type {number | null} */ (null),
  );
  const [shopDetails, setShopDetails] = useState(
    /** @type {Record<string, unknown> | null} */ (null),
  );
  const rawEditProductId = route.params?.productId;
  const editProductId = useMemo(() => {
    const parsed = Number(rawEditProductId ?? '');
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [rawEditProductId]);
  const [productId, setProductId] = useState(
    () => `prod_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
  );
  const [saveSubmitting, setSaveSubmitting] = useState(false);
  const defaultCategory = useMemo(
    () =>
      reduxCategoryKeys[0] ||
      mvpCategoryRootKeys(
        /** @type {Record<string, unknown>} */ (mvpCategoryData),
      )[0] ||
      'fashion',
    [reduxCategoryKeys],
  );
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(defaultCategory);
  const [gender, setGender] = useState('');
  const [subCategory, setSubCategory] = useState('');
  const [productType, setProductType] = useState('');
  const [picker, setPicker] = useState(
    /** @type {null | 'category' | 'sub' | 'type' | 'gender' | 'variantColor' | 'variantSize' | 'variantMaterial'} */ (
      null
    ),
  );
  const colorOptionsList = useMemo(
    () => buildColorOptionsFromJson(colorJson),
    [],
  );
  /** @type {Record<string, { value: string; label: string; color: string }>} */
  const colorByValue = useMemo(
    () => Object.fromEntries(colorOptionsList.map(c => [c.value, c])),
    [colorOptionsList],
  );
  const colorPickerValues = useMemo(
    () => colorOptionsList.map(c => c.value),
    [colorOptionsList],
  );
  /** @type {Record<string, string>} */
  const colorSwatchByValue = useMemo(
    () => Object.fromEntries(colorOptionsList.map(c => [c.value, c.color])),
    [colorOptionsList],
  );

  const [variantFields, setVariantFields] = useState({});
  const [dynamicVariantValues, setDynamicVariantValues] = useState({});

  const [variantColor, setVariantColor] = useState(
    /** @type {null | { value: string; label: string; color: string }} */ (
      null
    ),
  );
  const [variantSize, setVariantSize] = useState('');
  const [variantMaterial, setVariantMaterial] = useState('');
  const [variantStock, setVariantStock] = useState('');
  const [variantPrice, setVariantPrice] = useState('');
  const [variantError, setVariantError] = useState('');
  const [savedVariants, setSavedVariants] = useState(
    /** @type {{ id: string; details: { label: string; value: string }[]; stock: number }[]} */ ([]),
  );
  const [existingInventoryIds, setExistingInventoryIds] = useState(
    /** @type {number[]} */ ([]),
  );
  const [editingVariantId, setEditingVariantId] = useState(/** @type {string | null} */ (null));
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [continueSelling, setContinueSelling] = useState(false);
  const [fragile, setFragile] = useState(false);
  const [weightKg, setWeightKg] = useState('0');
  const [lengthCm, setLengthCm] = useState('0');
  const [widthCm, setWidthCm] = useState('0');
  const [heightCm, setHeightCm] = useState('0');
  const [brandName, setBrandName] = useState('');
  const [allowPickup, setAllowPickup] = useState(false);
  const [allowDelivery, setAllowDelivery] = useState(false);
  const [bulkEnabled, setBulkEnabled] = useState(false);
  const [bulkTiers, setBulkTiers] = useState(() => [newBulkTier()]);
  const [uploadedMedia, setUploadedMedia] = useState(
    /** @type {{ id: string; url: string; type: string }[]} */ ([]),
  );
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [mediaUploading, setMediaUploading] = useState(false);
  const [mediaUploadError, setMediaUploadError] = useState('');
  const [showValidationModal, setShowValidationModal] = useState(false);
  const [showFieldErrors, setShowFieldErrors] = useState(false);
  const [showFinishSheet, setShowFinishSheet] = useState(false);
  const [loadingExistingProduct, setLoadingExistingProduct] = useState(false);
  const [draftReady, setDraftReady] = useState(editProductId != null);
  const keepRestoredDynamicValues = useRef(false);

  const shopCategories = useMemo(
    () => parseShopCategories(shopDetails?.category),
    [shopDetails],
  );
  const categoryKey = String(category || shopCategories[0] || '').trim();
  const productCategoryOptions = useMemo(() => {
    if (categoryKey && !shopCategories.includes(categoryKey)) {
      return [categoryKey, ...shopCategories];
    }
    return shopCategories;
  }, [categoryKey, shopCategories]);
  const { subCategories, typesBySubCategory } = useMemo(
    () =>
      buildMvpCategoryFilters(
        /** @type {Record<string, unknown>} */ (reduxCategoryKeys),
        categoryKey,
      ),
    [categoryKey, reduxCategoryKeys],
  );

  useEffect(() => {
    if (keepRestoredDynamicValues.current) {
      keepRestoredDynamicValues.current = false;
    } else {
      setDynamicVariantValues({});
    }
    const activeCategory = reduxCategoryState.categories.find(
      item => item.category === categoryKey,
    );
    const parsedVariants = activeCategory?.variants
      ? JSON.parse(activeCategory?.variants)
      : '';

    setVariantFields(parsedVariants instanceof Object ? parsedVariants : {});
  }, [categoryKey, reduxCategoryState.categories]);

  useEffect(() => {
    if (editProductId != null || !user?.id) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(addProductDraftKey(user.id));
        if (cancelled || !raw) return;
        const draft = JSON.parse(raw);
        if (!draft || typeof draft !== 'object') return;
        if (draft.productId) setProductId(String(draft.productId));
        if (typeof draft.title === 'string') setTitle(draft.title);
        if (typeof draft.description === 'string') setDescription(draft.description);
        if (typeof draft.category === 'string' && draft.category && draft.category !== category) {
          keepRestoredDynamicValues.current = true;
          setCategory(draft.category);
        }
        if (typeof draft.gender === 'string') setGender(draft.gender);
        if (typeof draft.subCategory === 'string') setSubCategory(draft.subCategory);
        if (typeof draft.productType === 'string') setProductType(draft.productType);
        if (draft.dynamicVariantValues && typeof draft.dynamicVariantValues === 'object') {
          setDynamicVariantValues(draft.dynamicVariantValues);
        }
        setVariantColor(draft.variantColor ?? null);
        if (typeof draft.variantSize === 'string') setVariantSize(draft.variantSize);
        if (typeof draft.variantMaterial === 'string') setVariantMaterial(draft.variantMaterial);
        if (typeof draft.variantStock === 'string') setVariantStock(draft.variantStock);
        if (typeof draft.variantPrice === 'string') setVariantPrice(draft.variantPrice);
        if (Array.isArray(draft.savedVariants)) setSavedVariants(draft.savedVariants);
        if (typeof draft.price === 'string') setPrice(draft.price);
        if (typeof draft.quantity === 'string') setQuantity(draft.quantity);
        if (typeof draft.continueSelling === 'boolean') setContinueSelling(draft.continueSelling);
        if (typeof draft.fragile === 'boolean') setFragile(draft.fragile);
        if (typeof draft.weightKg === 'string') setWeightKg(draft.weightKg);
        if (typeof draft.lengthCm === 'string') setLengthCm(draft.lengthCm);
        if (typeof draft.widthCm === 'string') setWidthCm(draft.widthCm);
        if (typeof draft.heightCm === 'string') setHeightCm(draft.heightCm);
        if (typeof draft.brandName === 'string') setBrandName(draft.brandName);
        if (typeof draft.allowPickup === 'boolean') setAllowPickup(draft.allowPickup);
        if (typeof draft.allowDelivery === 'boolean') setAllowDelivery(draft.allowDelivery);
        if (typeof draft.bulkEnabled === 'boolean') setBulkEnabled(draft.bulkEnabled);
        if (Array.isArray(draft.bulkTiers) && draft.bulkTiers.length) {
          setBulkTiers(draft.bulkTiers.map((tier, index) => normalizeBulkFormTier(tier, index)));
        }
        if (Array.isArray(draft.uploadedMedia)) setUploadedMedia(draft.uploadedMedia);
        if (typeof draft.thumbnailUrl === 'string') setThumbnailUrl(draft.thumbnailUrl);
      } catch {
        // A bad draft should not block a new product.
      } finally {
        if (!cancelled) setDraftReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editProductId, user?.id]);

  useEffect(() => {
    if (!draftReady || editProductId != null || !user?.id) return undefined;
    const handle = setTimeout(() => {
      const draft = {
        productId,
        title,
        description,
        category,
        gender,
        subCategory,
        productType,
        dynamicVariantValues,
        variantColor,
        variantSize,
        variantMaterial,
        variantStock,
        variantPrice,
        savedVariants,
        price,
        quantity,
        continueSelling,
        fragile,
        weightKg,
        lengthCm,
        widthCm,
        heightCm,
        brandName,
        allowPickup,
        allowDelivery,
        bulkEnabled,
        bulkTiers,
        uploadedMedia,
        thumbnailUrl,
      };
      const hasProgress =
        title.trim() ||
        description.trim() ||
        gender ||
        subCategory ||
        productType ||
        brandName.trim() ||
        savedVariants.length > 0 ||
        uploadedMedia.length > 0 ||
        bulkEnabled ||
        variantColor ||
        variantSize ||
        variantMaterial ||
        variantStock ||
        variantPrice ||
        Object.values(dynamicVariantValues).some(value => String(value ?? '').trim());
      const key = addProductDraftKey(user.id);
      if (!hasProgress) {
        AsyncStorage.removeItem(key).catch(() => {});
        return;
      }
      AsyncStorage.setItem(key, JSON.stringify(draft)).catch(() => {});
    }, 400);
    return () => clearTimeout(handle);
  }, [
    draftReady,
    editProductId,
    user?.id,
    productId,
    title,
    description,
    category,
    gender,
    subCategory,
    productType,
    dynamicVariantValues,
    variantColor,
    variantSize,
    variantMaterial,
    variantStock,
    variantPrice,
    savedVariants,
    price,
    quantity,
    continueSelling,
    fragile,
    weightKg,
    lengthCm,
    widthCm,
    heightCm,
    brandName,
    allowPickup,
    allowDelivery,
    bulkEnabled,
    bulkTiers,
    uploadedMedia,
    thumbnailUrl,
  ]);

  useEffect(() => {
    if (!resolvedShopId || !user?.id || editProductId == null) return;
    let cancelled = false;
    (async () => {
      try {
        setLoadingExistingProduct(true);
        const data = await getProduct(resolvedShopId, editProductId, user.id);
        if (cancelled) return;
        const product = data?.product ?? data ?? {};
        const productSpecs = normalizeStoredSpecifications(product.specifications);
        const variantEntries = Array.isArray(productSpecs.variants)
          ? productSpecs.variants.map(normalizeVariantRecord)
          : [];

        setTitle(String(product.name ?? ''));
        setDescription(String(product.description ?? ''));
        setBrandName(String(product.brand ?? ''));
        setCategory(
          String(product.category ?? defaultCategory)
            .trim()
            .toLowerCase() || defaultCategory,
        );
        setGender(String(productSpecs.gender ?? ''));
        setSubCategory(String(product.subcategory ?? ''));
        setProductType(
          String(product.type ?? productSpecs.type ?? productSpecs.product_type ?? ''),
        );
        setAllowPickup(Boolean(productSpecs.delivery_methods?.pickup));
        setAllowDelivery(Boolean(productSpecs.delivery_methods?.delivery));
        setSavedVariants(variantEntries);
        const inventoryRows = Array.isArray(data?.inventory) ? data.inventory : [];
        setExistingInventoryIds(
          inventoryRows
            .map(row => Number(row?.id ?? row?.inventory_id))
            .filter(id => Number.isFinite(id) && id > 0),
        );

        const images = Array.isArray(product.images)
          ? product.images
              .map(item => String(item ?? '').trim())
              .filter(Boolean)
              .map((url, index) => ({
                id: `${editProductId}-img-${index}`,
                url,
                type: 'image',
              }))
          : [];
        setUploadedMedia(images);
        setThumbnailUrl(String(product.thumbnail_url ?? images[0]?.url ?? ''));
        const storedBulk = productSpecs.bulk_discount;
        if (storedBulk && typeof storedBulk === 'object') {
          setBulkEnabled(Boolean(storedBulk.enabled));
          const tiers = Array.isArray(storedBulk.tiers) ? storedBulk.tiers : [];
          if (tiers.length) {
            setBulkTiers(
              tiers.map((tier, index) =>
                normalizeBulkFormTier(
                  {
                    id: `tier_${editProductId}_${index}`,
                    minQty: String(tier.minQuantity ?? tier.minQty ?? ''),
                    totalPrice: tier.totalPrice,
                    unitPrice: tier.unitPrice,
                  },
                  index,
                ),
              ),
            );
          }
        }

        if (product.weight != null) {
          setWeightKg(String(product.weight));
        }
      } catch (error) {
        if (!cancelled) {
          Alert.alert(
            'Could not load product',
            error instanceof Error ? error.message : 'The product could not be loaded.',
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingExistingProduct(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [defaultCategory, editProductId, resolvedShopId, user?.id]);

  const dynamicVariantEntries = useMemo(
    () =>
      Object.entries(variantFields ?? {}).filter(
        ([, options]) => Array.isArray(options) && options.length > 0,
      ),
    [variantFields],
  );

  const genderOptions = useMemo(() => {
    const row = reduxCategoryState.categories.find(item => item.category === categoryKey);
    const keys = Object.keys(row?.productType ?? {})
      .map(key => String(key).trim().toLowerCase())
      .filter(key => GENDER_OPTIONS.includes(key));
    const fromCategory = GENDER_OPTIONS.filter(key => keys.includes(key));
    return fromCategory.length ? fromCategory : GENDER_OPTIONS;
  }, [categoryKey, reduxCategoryState.categories]);

  const categoryRow = useMemo(
    () => reduxCategoryState.categories.find(item => item.category === categoryKey),
    [categoryKey, reduxCategoryState.categories],
  );
  const isGenderCategory =
    isGenderDrivenCategory(categoryKey) || categoryRowUsesGender(categoryRow?.productType);

  const typeOptions = useMemo(() => {
    if (isGenderCategory) {
      const fromCategory = categoryRow?.productType?.[String(gender).trim().toLowerCase()];
      if (Array.isArray(fromCategory) && fromCategory.length) return fromCategory;
      return getGenderDrivenTypeOptions(categoryKey, gender);
    }
    const sub = String(subCategory || '').trim();
    if (!sub) return [];
    return typesBySubCategory.get(sub) ?? [];
  }, [categoryKey, categoryRow, gender, isGenderCategory, subCategory, typesBySubCategory]);

  /** MVP: single shop — always the first shop returned for the signed-in owner. */
  useEffect(() => {
    let cancelled = false;
    const uid = user?.id;

    (async () => {
      if (!uid) {
        if (!cancelled) {
          setResolvedShopId(null);
          setShopDetails(null);
          setCategory(defaultCategory);
        }
        return;
      }

      try {
        const shops = await fetchOwnerShops(uid);
        if (cancelled) return;

        const first =
          Array.isArray(shops) && shops.length > 0 ? shops[0] : null;
        const idRaw = first?.id ?? first?.shop_id;
        const sid =
          typeof idRaw === 'number' ? idRaw : parseInt(String(idRaw ?? ''), 10);

        if (!Number.isNaN(sid) && sid > 0) {
          setResolvedShopId(sid);
          try {
            const shop = await fetchShopDetails(sid, uid);
            if (!cancelled) {
              setShopDetails(shop);
              const savedCategories = parseShopCategories(shop?.category);
              setCategory(savedCategories[0] || '');
            }
          } catch {
            if (!cancelled) {
              setShopDetails(null);
              setCategory(defaultCategory);
            }
          }
          return;
        }

        if (!cancelled) {
          setResolvedShopId(null);
          setShopDetails(null);
          setCategory(defaultCategory);
        }
      } catch {
        if (!cancelled) {
          setResolvedShopId(null);
          setShopDetails(null);
          setCategory(defaultCategory);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id, defaultCategory]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', e => {
      if (mediaUploading) {
        e.preventDefault();
      }
    });
    return unsubscribe;
  }, [navigation, mediaUploading]);

  const variantCtx = useMemo(() => {
    const cat = categoryKey;
    const sub = String(subCategory || '');
    const typ = String(productType || '');
    const sizeConfig = resolveSizeOptions({
      category: cat,
      subCategory: sub,
      type: typ,
    });
    const clothingSubType = resolveClothingSubType({
      category: cat,
      subCategory: sub,
      type: typ,
    });
    const clothingSubTypeConfig = getClothingSubtypeConfig(clothingSubType);
    const resolvedSizeOptions =
      sizeConfig.key === 'clothing' && clothingSubTypeConfig
        ? clothingSubTypeConfig.options
        : sizeConfig.options;
    const sizeFieldLabel =
      sizeConfig.key === 'shoes'
        ? 'Size'
        : sizeConfig.key === 'clothing' && clothingSubTypeConfig
          ? `${clothingSubTypeConfig.label} size`
          : sizeConfig.label.replace(/s$/i, '');
    const materialStrings = materialStringsForSizeKey(sizeConfig.key);
    const materialFieldLabel =
      sizeConfig.key === 'food' ? 'Packaging' : 'Material';
    const materialPlaceholder =
      sizeConfig.key === 'food' ? 'Select packaging' : 'Select a material';
    const sizePlaceholder =
      sizeConfig.key === 'shoes'
        ? 'Select a size'
        : sizeConfig.key === 'clothing' && clothingSubTypeConfig
          ? `Select a ${clothingSubTypeConfig.label.toLowerCase()} size`
          : `Select ${sizeConfig.label.toLowerCase()}`;
    return {
      sizeConfigKey: sizeConfig.key,
      resolvedSizeOptions,
      sizeFieldLabel,
      materialStrings,
      materialFieldLabel,
      materialPlaceholder,
      sizePlaceholder,
    };
  }, [categoryKey, subCategory, productType]);

  const canAddVariant = useMemo(() => {
    const stockStr = variantStock.trim();
    const stockOk =
      stockStr !== '' && /^\d+$/.test(stockStr) && Number(stockStr) > 0;
    const priceRaw = String(variantPrice)
      .replace(/,/g, '')
      .replace(/[^\d.]/g, '');
    const priceNum = Number(priceRaw);
    const priceOk = priceRaw !== '' && !Number.isNaN(priceNum) && priceNum > 0;
    return stockOk && priceOk;
  }, [variantStock, variantPrice]);

  const variantStockTotal = useMemo(
    () => savedVariants.reduce((t, v) => t + Number(v?.stock || 0), 0),
    [savedVariants],
  );
  const hasVariantsList = savedVariants.length > 0;
  const variantPriceTotal = useMemo(
    () =>
      savedVariants.every(variant => {
        const priceLine = variant.details.find(
          detail => String(detail?.label ?? '').toLowerCase() === 'price',
        );
        const numeric = Number(
          String(priceLine?.value ?? '')
            .replace(/[^\d.]/g, '')
            .replace(/\.(?=.*\.)/g, ''),
        );
        return Number.isFinite(numeric) && numeric > 0;
      }),
    [savedVariants],
  );
  const isPriceValid = hasVariantsList ? variantPriceTotal : false;
  const isQuantityValid = hasVariantsList ? variantStockTotal > 0 : false;
  const hasFashionGender = !isGenderCategory || gender.trim().length > 0;
  const hasCoreFields =
    title.trim().length > 1 &&
    category.trim().length > 0 &&
    hasVariantsList &&
    isPriceValid &&
    isQuantityValid &&
    hasFashionGender &&
    uploadedMedia.length > 0;
  const hasCategoryFields = isGenderCategory
    ? productType.trim().length > 0
    : subCategory.trim().length > 0 && productType.trim().length > 0;

  const missingRequiredFields = useMemo(() => {
    const missing = [];
    if (title.trim().length <= 1) missing.push('Product name');
    if (!category.trim()) missing.push('Category');
    if (isGenderCategory && !gender.trim()) missing.push('Gender');
    if (!isGenderCategory && !subCategory.trim()) missing.push('Sub category');
    if (!productType.trim()) missing.push('Type');
    if (uploadedMedia.length === 0) missing.push('Product image');
    if (!hasVariantsList) {
      missing.push('At least one variant');
    } else if (variantListIssue(savedVariants)) {
      missing.push('Variant options');
    } else {
      if (!isQuantityValid) missing.push('Variant quantity');
      if (!isPriceValid) missing.push('Variant price');
    }
    return missing;
  }, [
    title,
    category,
    isGenderCategory,
    gender,
    subCategory,
    productType,
    uploadedMedia.length,
    hasVariantsList,
    savedVariants,
    isQuantityValid,
    isPriceValid,
  ]);

  const fieldInvalid = (name) => showFieldErrors && missingRequiredFields.includes(name);
  const variantSectionInvalid =
    fieldInvalid('At least one variant') ||
    fieldInvalid('Variant quantity') ||
    fieldInvalid('Variant price') ||
    fieldInvalid('Variant options');

  const handleRemoveMedia = useCallback(mediaId => {
    const item = uploadedMedia.find(media => media.id === mediaId);
    if (!item) return;
    setMediaUploadError('');
    setMediaUploading(true);
    const finish = () => {
      setUploadedMedia(prev => {
        const next = prev.filter(media => media.id !== mediaId);
        setThumbnailUrl(current => (current === item.url ? next[0]?.url ?? '' : current));
        return next;
      });
      setMediaUploading(false);
    };
    const url = String(item.url ?? '');
    if (!url.startsWith('http') || !resolvedShopId) {
      finish();
      return;
    }
    deleteProductImage(resolvedShopId, url, item.type)
      .then(finish)
      .catch(err => {
        setMediaUploading(false);
        setMediaUploadError(err instanceof Error ? err.message : 'Could not delete the image.');
      });
  }, [resolvedShopId, uploadedMedia]);

  const handlePickMedia = useCallback(async () => {
    if (!resolvedShopId) {
      Alert.alert(
        'No shop',
        'Create a shop in settings before adding products.',
      );
      return;
    }
    if (uploadedMedia.length >= MAX_PRODUCT_MEDIA) {
      Alert.alert(
        'Media limit',
        `You can add up to ${MAX_PRODUCT_MEDIA} photos or videos.`,
      );
      return;
    }

    try {
      setMediaUploadError('');
      setMediaUploading(true);
      const picked = await launchImageLibrary({
        mediaType: 'mixed',
        selectionLimit: 1,
        quality: 0.8,
        presentationStyle: 'fullScreen',
      });
      if (picked.didCancel) return;
      if (picked.errorCode) {
        throw new Error(picked.errorMessage || 'Could not open your photos.');
      }
      const asset = picked.assets?.[0];
      if (!asset?.uri) {
        throw new Error('No photo was selected.');
      }

      const name =
        asset.fileName ||
        `upload.${String(asset.uri).split('.').pop() || 'jpg'}`;
      const formFile = {
        uri: asset.uri,
        type: asset.type ?? asset.mimeType ?? 'image/jpeg',
        name,
        fileName: name,
      };

      const uploadResponse = await uploadProductImage(
        resolvedShopId,
        formFile,
        productId,
      );
      const image = uploadResponse?.image;
      const url = image?.url || image?.secure_url;
      if (!url) {
        throw new Error('Upload response missing image URL.');
      }

      setUploadedMedia(prev => {
        if (prev.length >= MAX_PRODUCT_MEDIA) return prev;
        return [
          ...prev,
          {
            id: `${Date.now()}-${prev.length}`,
            url,
            type: String(image?.format || formFile.type),
          },
        ];
      });
      setThumbnailUrl(prev => prev || url);
    } catch (err) {
      setMediaUploadError(
        err instanceof Error ? err.message : 'Upload failed.',
      );
    } finally {
      setMediaUploading(false);
    }
  }, [productId, resolvedShopId, uploadedMedia.length]);

  const clearVariantFields = useCallback(() => {
    setVariantColor(null);
    setVariantSize('');
    
    setVariantMaterial('');
    setVariantStock('');
    setVariantPrice('');
    setVariantError('');
  }, []);

  const handleVariantStockChange = useCallback(text => {
    const value = String(text).replace(/,/g, '');
    if (value === '' || /^\d+$/.test(value)) {
      setVariantStock(value);
      setVariantError('');
    }
  }, []);

  const handleVariantPriceChange = useCallback(text => {
    setVariantPrice(formatPriceInput(text));
    setVariantError('');
  }, []);

  /**
   * Build the in-progress variant into the saved list without requiring a separate tap.
   * @returns {{ ok: true; variants: typeof savedVariants } | { ok: false; error: string }}
   */
  const commitPendingVariant = useCallback(() => {
    const stockStr = variantStock.trim();
    const stockInvalid =
      !stockStr || !/^\d+$/.test(stockStr) || Number(stockStr) <= 0;
    const priceRaw = String(variantPrice)
      .replace(/,/g, '')
      .replace(/[^\d.]/g, '');
    const priceNum = Number(priceRaw);
    const priceInvalid = !priceRaw || Number.isNaN(priceNum) || priceNum <= 0;

    if (stockInvalid || priceInvalid) {
      return {
        ok: false,
        error:
          'Please enter a valid variant quantity and price. Color, size, and material are optional.',
      };
    }

    const baseDetails = buildVariantSnapshot({
      color: variantColor,
      size: variantSize.trim(),
      material: variantMaterial.trim(),
      price: variantPrice.trim(),
      stock: variantStock.trim(),
      sizeDetailLabel: variantCtx.sizeFieldLabel,
      materialDetailLabel: variantCtx.materialFieldLabel,
    });

    const dynamicDetails = dynamicVariantEntries.flatMap(([fieldKey, fieldOptions]) => {
      if (fieldKey === 'color' || fieldKey === 'size' || fieldKey === 'material') return [];
      if (!Array.isArray(fieldOptions) || fieldOptions.length === 0) return [];
      const selectedValue =
        fieldKey === 'color'
          ? variantColor?.label
          : fieldKey === 'size'
            ? variantSize
            : fieldKey === 'material'
              ? variantMaterial
              : dynamicVariantValues[fieldKey];
      if (!selectedValue) return [];
      return [{ label: formatMvpCategoryLabel(fieldKey), value: String(selectedValue) }];
    });

    const details = [...baseDetails, ...dynamicDetails].filter(
      (detail, index, arr) =>
        arr.findIndex(item => item.label === detail.label && item.value === detail.value) === index,
    );

    const nextVariant = {
      id: editingVariantId ?? `${Date.now()}`,
      details,
      stock: Number(variantStock),
    };
    const comparedVariants = editingVariantId
      ? savedVariants
          .filter(item => item.id !== editingVariantId)
          .concat(nextVariant)
      : savedVariants.concat(nextVariant);
    const listIssue = variantListIssue(comparedVariants);
    if (listIssue) {
      return { ok: false, error: listIssue };
    }
    return { ok: true, variants: comparedVariants };
  }, [
    variantStock,
    variantColor,
    variantSize,
    variantMaterial,
    variantPrice,
    dynamicVariantEntries,
    dynamicVariantValues,
    variantCtx.sizeFieldLabel,
    variantCtx.materialFieldLabel,
    editingVariantId,
    savedVariants,
  ]);

  const applyCommittedVariants = useCallback(
    variants => {
      setSavedVariants(variants);
      setEditingVariantId(null);
      clearVariantFields();
      setDynamicVariantValues({});
    },
    [clearVariantFields],
  );

  const handleSaveVariant = useCallback(() => {
    const result = commitPendingVariant();
    if (!result.ok) {
      setVariantError(result.error);
      return;
    }
    applyCommittedVariants(result.variants);
  }, [commitPendingVariant, applyCommittedVariants]);

  const onSave = useCallback(() => {
    let nextVariants = savedVariants;
    if (canAddVariant) {
      const result = commitPendingVariant();
      if (!result.ok) {
        setVariantError(result.error);
        Alert.alert('Variant', result.error);
        return;
      }
      nextVariants = result.variants;
      applyCommittedVariants(nextVariants);
    }

    const stockTotal = nextVariants.reduce(
      (total, variant) => total + Number(variant?.stock || 0),
      0,
    );
    const pricesOk = nextVariants.every(variant => {
      const priceLine = Array.isArray(variant?.details)
        ? variant.details.find(
            detail => String(detail?.label ?? '').toLowerCase() === 'price',
          )
        : null;
      const numeric = Number(
        String(priceLine?.value ?? '')
          .replace(/[^\d.]/g, '')
          .replace(/\.(?=.*\.)/g, ''),
      );
      return Number.isFinite(numeric) && numeric > 0;
    });
    const listIssue = variantListIssue(nextVariants);
    const coreOk =
      title.trim().length > 1 &&
      category.trim().length > 0 &&
      nextVariants.length > 0 &&
      pricesOk &&
      stockTotal > 0 &&
      hasFashionGender &&
      uploadedMedia.length > 0 &&
      !listIssue;

    if (!coreOk || !hasCategoryFields) {
      setShowFieldErrors(true);
      setShowValidationModal(true);
      return;
    }
    setShowFinishSheet(true);
  }, [
    canAddVariant,
    commitPendingVariant,
    applyCommittedVariants,
    savedVariants,
    title,
    category,
    hasFashionGender,
    uploadedMedia.length,
    hasCategoryFields,
  ]);

  const closeVariantEditor = useCallback(() => {
    setEditingVariantId(null);
    clearVariantFields();
    setDynamicVariantValues({});
  }, [clearVariantFields]);

  const openVariantEditor = useCallback((variant) => {
    const details = Array.isArray(variant?.details) ? variant.details : [];
    const valueFor = (...labels) => {
      const wanted = labels.map(label => String(label).trim().toLowerCase());
      const found = details.find(detail =>
        wanted.includes(String(detail?.label ?? '').trim().toLowerCase()),
      );
      return found ? String(found.value ?? '') : '';
    };
    const nextValues = {};
    for (const [fieldKey] of dynamicVariantEntries) {
      const selected = valueFor(fieldKey, formatMvpCategoryLabel(fieldKey));
      if (!selected) continue;
      nextValues[fieldKey] = selected;
      if (fieldKey === 'color') {
        const opt = colorByValue[selected] ?? Object.values(colorByValue).find(
          item => String(item?.label ?? '').toLowerCase() === selected.toLowerCase(),
        );
        setVariantColor(
          opt
            ? { value: opt.value, label: opt.label, color: opt.color }
            : { value: selected, label: selected, color: '#CCCCCC' },
        );
      }
      if (fieldKey === 'size') setVariantSize(selected);
      if (fieldKey === 'material') setVariantMaterial(selected);
    }
    setDynamicVariantValues(nextValues);
    setVariantStock(String(variant?.stock ?? valueFor('quantity', 'stock') ?? ''));
    setVariantPrice(valueFor('price', 'variant price'));
    setVariantError('');
    setEditingVariantId(variant.id);
  }, [colorByValue, dynamicVariantEntries]);

  const handleDeleteVariant = useCallback(variantId => {
    setSavedVariants(prev => prev.filter(item => item.id !== variantId));
  }, []);

  const handlePickerSelect = useCallback(
    raw => {
      const s = String(raw);
      if (picker && variantFields && Object.prototype.hasOwnProperty.call(variantFields, picker)) {
        setDynamicVariantValues(prev => ({ ...prev, [picker]: s }));
        if (picker === 'color') {
          const opt = colorByValue[s];
          setVariantColor(
            opt
              ? { value: opt.value, label: opt.label, color: opt.color }
              : null,
          );
        }
        if (picker === 'size') {
          setVariantSize(s);
        }
        if (picker === 'material') {
          setVariantMaterial(s);
        }
        setVariantError('');
        return;
      }

      switch (picker) {
        case 'category':
          setCategory(s);
          break;
        case 'sub':
          setSubCategory(s);
          setProductType('');
          break;
        case 'type':
          setProductType(s);
          if (isGenderCategory) {
            setSubCategory(s);
          }
          break;
        case 'gender':
          setGender(s);
          setProductType('');
          break;
        case 'variantColor': {
          const opt = colorByValue[s];
          setVariantColor(
            opt
              ? { value: opt.value, label: opt.label, color: opt.color }
              : null,
          );
          setVariantError('');
          break;
        }
        case 'variantSize':
          setVariantSize(s);
          setVariantError('');
          break;
        case 'variantMaterial':
          setVariantMaterial(s);
          setVariantError('');
          break;
        default:
          break;
      }
    },
    [picker, colorByValue, variantFields, categoryKey, isGenderCategory],
  );

  const optionPickerProps = useMemo(() => {
    if (!picker) {
      return {
        title: '',
        options: /** @type {string[]} */ ([]),
        formatLabel: (/** @type {string} */ s) => s,
        swatchByValue: undefined,
      };
    }
    if (picker === 'category') {
      return {
        title: 'Category',
        options: productCategoryOptions,
        formatLabel: formatMvpCategoryLabel,
        swatchByValue: undefined,
      };
    }
    if (picker === 'sub') {
      return {
        title: 'Sub category',
        options: subCategories,
        formatLabel: formatMvpCategoryLabel,
        swatchByValue: undefined,
      };
    }
    if (picker === 'type') {
      return {
        title: 'Type',
        options: typeOptions,
        formatLabel: formatMvpCategoryLabel,
        swatchByValue: undefined,
      };
    }
    if (picker === 'gender') {
      return {
        title: 'Gender',
        options: genderOptions,
        formatLabel: formatMvpCategoryLabel,
        swatchByValue: undefined,
      };
    }
    if (picker === 'variantColor') {
      return {
        title: 'Color',
        options: colorPickerValues,
        formatLabel: v => colorByValue[v]?.label ?? v,
        swatchByValue: colorSwatchByValue,
      };
    }
    if (picker === 'variantSize') {
      return {
        title: variantCtx.sizeFieldLabel,
        options: variantCtx.resolvedSizeOptions,
        formatLabel: s => s,
        swatchByValue: undefined,
      };
    }
    if (picker === 'variantMaterial') {
      return {
        title: variantCtx.materialFieldLabel,
        options: variantCtx.materialStrings,
        formatLabel: s => s,
        swatchByValue: undefined,
      };
    }
    if (variantFields[picker]) {
      return {
        title: picker,
        options: variantFields[picker],
        formatLabel: formatMvpCategoryLabel,
        swatchByValue: undefined,
      };
    }
    return {
      title: '',
      options: /** @type {string[]} */ ([]),
      formatLabel: (/** @type {string} */ s) => s,
      swatchByValue: undefined,
    };
  }, [
    picker,
    productCategoryOptions,
    subCategories,
    typeOptions,
    colorPickerValues,
    colorByValue,
    colorSwatchByValue,
    variantFields,
    variantCtx.sizeFieldLabel,
    variantCtx.resolvedSizeOptions,
    variantCtx.materialFieldLabel,
    variantCtx.materialStrings,
  ]);

  const onContinueFinalSave = useCallback(async () => {
    const uid = user?.id;
    if (!uid) {
      Alert.alert(
        'Sign in required',
        'Sign in as a vendor to create products.',
      );
      return;
    }
    if (!resolvedShopId) {
      Alert.alert(
        'No shop',
        'Create a shop in settings before adding products.',
      );
      return;
    }
    const brandTrim = brandName.trim();
    // if (!brandTrim) {
    //   Alert.alert('Complete the form', 'Brand name is required.');
    //   return;
    // }
    const qtyCheck = hasVariantsList ? variantStockTotal : 0;
    if (!hasVariantsList || !qtyCheck || qtyCheck <= 0) {
      Alert.alert(
        'Complete the form',
        'Add at least one valid variant with quantity greater than 0.',
      );
      return;
    }

    const priceCheck = hasVariantsList
      ? savedVariants.every(variant => {
          const priceLine = variant.details.find(
            detail => String(detail?.label ?? '').toLowerCase() === 'price',
          );
          const numeric = Number(
            String(priceLine?.value ?? '')
              .replace(/[^\d.]/g, '')
              .replace(/\.(?=.*\.)/g, ''),
          );
          return Number.isFinite(numeric) && numeric > 0;
        })
      : false;
    if (!priceCheck) {
      Alert.alert(
        'Complete the form',
        'Each saved variant must have a valid price greater than 0.',
      );
      return;
    }
    const listIssue = variantListIssue(savedVariants);
    if (listIssue) {
      Alert.alert('Complete the form', listIssue);
      return;
    }
    const discountIssue = bulkDiscountIssue(bulkEnabled, bulkTiers);
    if (discountIssue) {
      Alert.alert('Bulk discount', discountIssue);
      return;
    }
    // if (!isPriceValid) {
    //   Alert.alert('Complete the form', 'Enter a valid price.');
    //   return;
    // }

    const descriptionTrim = String(description ?? '').trim();
    if (descriptionTrim && !scanMessage(descriptionTrim).isAllowed) {
      Alert.alert(
        'Description not allowed',
        'Product descriptions cannot include phone numbers, email addresses, or links to chat off DeeDyte. Keep buyer contact on the app.',
      );
      return;
    }

    setSaveSubmitting(true);
    try {
      const { productPayload, inventoryPayload } = buildProductCreatePayloads({
        title,
        description: descriptionTrim,
        category: categoryKey,
        subCategory,
        type: productType,
        gender,
        brand: brandTrim,
        tags: [],
        savedVariants,
        allowPickup,
        allowDelivery,
        price: getVariantPriceRange(savedVariants),
        // price,
        // quantity,
        continueSelling,
        loadedSpecifications: {},
      });

      productPayload.specifications = {
        ...(productPayload.specifications ?? {}),
        generated_product_id: productId,
        bulk_discount: bulkEnabled
          ? {
              enabled: true,
              tiers: bulkTiers.map(tier => {
                const minQuantity = Number(String(tier.minQty).replace(/[^\d]/g, ''));
                const unitPrice = resolveBulkUnitPrice(tier);
                return {
                  minQuantity,
                  // Store pack total for checkout/PDP; vendors enter per-item price in the form.
                  totalPrice: Math.round(unitPrice * minQuantity * 100) / 100,
                };
              }),
            }
          : { enabled: false, tiers: [] },
      };

      if (Array.isArray(uploadedMedia) && uploadedMedia.length > 0) {
        productPayload.images = uploadedMedia.map(item => item.url);
      }
      const firstImage = uploadedMedia.find(item => {
        const url = String(item?.url ?? '');
        const type = String(item?.type ?? '').toLowerCase();
        if (type.startsWith('image') || type === 'image') return true;
        if (type.startsWith('video') || type === 'video') return false;
        return /\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i.test(url);
      });
      productPayload.thumbnail_url =
        firstImage?.url || thumbnailUrl || (uploadedMedia[0] ? uploadedMedia[0].url : null);
      productPayload.image_folder_id = productId;

      if (editProductId != null) {
        const result = await updateProduct(
          resolvedShopId,
          editProductId,
          uid,
          productPayload,
        );
        const rawProduct = result?.product ?? result ?? {};
        const updatedProductId =
          rawProduct.id ?? rawProduct.product_id ?? editProductId;
        if (updatedProductId == null || Number(updatedProductId) <= 0) {
          throw new Error('Invalid response from server (missing product id).');
        }

        const returnedInventory = Array.isArray(result?.inventory) ? result.inventory : [];
        const inventoryIds = [
          ...existingInventoryIds,
          ...returnedInventory
            .map(row => Number(row?.id ?? row?.inventory_id))
            .filter(id => Number.isFinite(id) && id > 0),
        ];
        const uniqueInventoryIds = [...new Set(inventoryIds)];
        await Promise.all(
          uniqueInventoryIds.map(inventoryId =>
            deleteInventory(resolvedShopId, Number(updatedProductId), inventoryId, uid),
          ),
        );
        await createInventory(
          resolvedShopId,
          Number(updatedProductId),
          uid,
          inventoryPayload,
        );
      } else {
        const data = await createProduct(resolvedShopId, uid, productPayload);
        const rawProduct = data?.product;
        const product =
          rawProduct && typeof rawProduct === 'object'
            ? /** @type {Record<string, unknown>} */ (rawProduct)
            : {};
        const productIdRaw = product.id ?? product.product_id;
        const createdProductId =
          typeof productIdRaw === 'number'
            ? productIdRaw
            : parseInt(String(productIdRaw ?? ''), 10);
        if (
          createdProductId == null ||
          Number.isNaN(Number(createdProductId)) ||
          Number(createdProductId) <= 0
        ) {
          throw new Error('Invalid response from server (missing product id).');
        }
        await createInventory(
          resolvedShopId,
          createdProductId,
          uid,
          inventoryPayload,
        );
        if (user?.id) {
          await AsyncStorage.removeItem(addProductDraftKey(user.id));
        }
      }
      setShowFinishSheet(false);
      Alert.alert('Saved', 'Product is live as active.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch (e) {
      Alert.alert(
        'Save failed',
        e instanceof Error ? e.message : 'Something went wrong.',
      );
    } finally {
      setSaveSubmitting(false);
    }
  }, [
    user?.id,
    resolvedShopId,
    brandName,
    allowPickup,
    allowDelivery,
    hasVariantsList,
    variantStockTotal,
    savedVariants,
    title,
    description,
    categoryKey,
    subCategory,
    productType,
    gender,
    continueSelling,
    uploadedMedia,
    thumbnailUrl,
    productId,
    editProductId,
    existingInventoryIds,
    navigation,
    bulkEnabled,
    bulkTiers,
  ]);

  return (
    <KeyboardAvoidingView
      style={[styles.root, { paddingTop: 0 }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
      {/* <View style={styles.header}>
        <TouchableOpacity
          style={styles.backHit}
          onPress={() => navigation.goBack()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Icon name="chevron-back" size={26} color="#111111" />
        </TouchableOpacity>
        <Text style={styles.title}>New product</Text>
        <View style={styles.headerSpacer} />
      </View> */}

      {loadingExistingProduct ? (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color="#00926e" />
          <Text style={styles.loadingOverlayText}>Loading product details…</Text>
        </View>
      ) : null}

      <ScrollView
        style={styles.scrollFlex}
        contentContainerStyle={[styles.scroll, { paddingBottom: 16 }]}
        pointerEvents={mediaUploading || loadingExistingProduct ? 'none' : 'auto'}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          <Text style={[styles.label, fieldInvalid('Product name') && styles.labelError]}>Product title</Text>
          <TextInput
            style={[styles.input, fieldInvalid('Product name') && styles.inputError]}
            placeholder="Product Title"
            placeholderTextColor="#9CA3AF"
            value={title}
            onChangeText={setTitle}
          />

          <Text style={[styles.label, styles.spaceTop]}>
            Product description
          </Text>
          <View style={styles.toolbarRow}>
            <Icon name="text" size={18} color="#111111" />
            <Icon name="text-outline" size={18} color="#111111" />
            <Icon name="remove-outline" size={18} color="#111111" />
            <Icon name="arrow-undo-outline" size={18} color="#111111" />
            <Icon name="arrow-redo-outline" size={18} color="#111111" />
          </View>
          <TextInput
            style={styles.descriptionInput}
            multiline
            textAlignVertical="top"
            placeholder=""
            value={description}
            onChangeText={setDescription}
          />

          <Text style={[styles.label, styles.spaceTop, fieldInvalid('Product image') && styles.labelError]}>Media</Text>
          <View style={[styles.mediaBox, fieldInvalid('Product image') && styles.mediaBoxError]}>
            <View style={styles.mediaBtnsRow}>
              <TouchableOpacity
                style={[
                  styles.mediaBtnActive,
                  (mediaUploading || uploadedMedia.length >= MAX_PRODUCT_MEDIA) &&
                    styles.mediaBtnDisabled,
                ]}
                activeOpacity={0.88}
                onPress={
                  mediaUploading || uploadedMedia.length >= MAX_PRODUCT_MEDIA
                    ? undefined
                    : handlePickMedia
                }
                disabled={mediaUploading || uploadedMedia.length >= MAX_PRODUCT_MEDIA}
              >
                <Text style={styles.mediaBtnActiveText}>
                  {mediaUploading ? 'Uploading…' : 'Upload new'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.mediaBtnGhost,
                  (mediaUploading || uploadedMedia.length >= MAX_PRODUCT_MEDIA) &&
                    styles.mediaBtnDisabled,
                ]}
                activeOpacity={0.88}
                onPress={
                  mediaUploading || uploadedMedia.length >= MAX_PRODUCT_MEDIA
                    ? undefined
                    : handlePickMedia
                }
                disabled={mediaUploading || uploadedMedia.length >= MAX_PRODUCT_MEDIA}
              >
                <Text style={styles.mediaBtnGhostText}>Select existing</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.mediaHint}>
              Up to {MAX_PRODUCT_MEDIA} photos or videos
            </Text>
            {mediaUploadError ? (
              <Text style={styles.errorText}>{mediaUploadError}</Text>
            ) : null}
          </View>
          {uploadedMedia.length > 0 ? (
            <View style={styles.uploadedMediaGrid}>
              {uploadedMedia.map(item => (
                <View style={styles.uploadedMediaCard} key={item.id}>
                  <Image
                    source={{ uri: item.url }}
                    style={styles.uploadedMediaImage}
                    resizeMode="cover"
                  />
                  <TouchableOpacity
                    style={styles.uploadedMediaRemove}
                    onPress={
                      mediaUploading
                        ? undefined
                        : () => handleRemoveMedia(item.id)
                    }
                    disabled={mediaUploading}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Remove media"
                  >
                    <Icon name="close-circle" size={22} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={[styles.label, fieldInvalid('Category') && styles.labelError]}>Category</Text>
          <SelectField
            value={categoryKey ? formatMvpCategoryLabel(categoryKey) : 'Select a category'}
            onPress={() => setPicker('category')}
            disabled={productCategoryOptions.length === 0}
            invalid={fieldInvalid('Category')}
          />
          <Text style={styles.infoText}>
            <Text style={styles.infoPrefix}>info:</Text>{' '}
            <Text style={styles.infoTextItalic}>
              {productCategoryOptions.length
                ? 'These are the categories selected for this shop.'
                : 'Add categories in shop settings before creating a product.'}
            </Text>
          </Text>
          {isGenderCategory ? (
            <>
              <Text style={[styles.label, styles.spaceTop, fieldInvalid('Gender') && styles.labelError]}>Gender</Text>
              <SelectField
                value={
                  gender ? formatMvpCategoryLabel(gender) : 'Select gender'
                }
                onPress={() => setPicker('gender')}
                invalid={fieldInvalid('Gender')}
              />
            </>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Attributes</Text>
          <View style={styles.row}>
            {!isGenderCategory ? (
              <View style={styles.half}>
                <Text style={[styles.label, fieldInvalid('Sub category') && styles.labelError]}>Sub-Category</Text>
                <SelectField
                  value={
                    subCategory
                      ? formatMvpCategoryLabel(subCategory)
                      : 'Select sub category'
                  }
                  onPress={() => setPicker('sub')}
                  disabled={subCategories.length === 0}
                  invalid={fieldInvalid('Sub category')}
                />
              </View>
            ) : null}
            <View
              style={isGenderCategory ? styles.fullWidthField : styles.half}
            >
              <Text style={[styles.label, fieldInvalid('Type') && styles.labelError]}>Product-Type</Text>
              <SelectField
                value={
                  productType
                    ? formatMvpCategoryLabel(productType)
                    : 'Select type'
                }
                onPress={() =>
                  isGenderCategory
                    ? gender.trim() && setPicker('type')
                    : subCategory.trim() && setPicker('type')
                }
                disabled={
                  isGenderCategory
                    ? !gender.trim() || typeOptions.length === 0
                    : !subCategory.trim() || typeOptions.length === 0
                }
                invalid={fieldInvalid('Type')}
              />
            </View>
          </View>
        </View>

        <View style={[styles.card, variantSectionInvalid && styles.cardError]}>
          <Text style={[styles.sectionTitle, variantSectionInvalid && styles.labelError]}>Options (Variant)</Text>
          <View style={styles.optionHeader}>
            <Icon name="add-circle-outline" size={20} color="#111111" />
            <Text style={styles.optionHeaderText}>
              Add options like color or size.
            </Text>
          </View>
          <Text style={styles.variantFormHint}>
            Quantity and variant price are required. Color, size, and material
            are optional.
          </Text>
          {dynamicVariantEntries.length > 0
            ? dynamicVariantEntries.map(([fieldKey, fieldOptions]) => {
                const displayLabel = formatMvpCategoryLabel(fieldKey);
                const selectedValue =
                  fieldKey === 'color'
                    ? variantColor?.label
                    : fieldKey === 'size'
                      ? variantSize
                      : fieldKey === 'material'
                        ? variantMaterial
                        : dynamicVariantValues[fieldKey];

                return (
                  <View key={fieldKey || `variant-${displayLabel}`}>
                    <VariantFieldLabel title={displayLabel} optional />
                    <SelectField
                      value={
                        selectedValue
                          ? String(selectedValue)
                          : `Select a ${displayLabel.toLowerCase()}`
                      }
                      onPress={() => setPicker(fieldKey)}
                    />
                  </View>
                );
              })
            : null}
          {/* const fieldName = String(variant ?? '').trim();
                const normalized = fieldName.toLowerCase();
                const pickerKey =
                  normalized.includes('color')
                    ? 'variantColor'
                    : normalized.includes('size')
                      ? 'variantSize'
                      : normalized.includes('material')
                        ? 'variantMaterial'
                        : 'variantColor';
                const displayLabel = fieldName ? fieldName.charAt(0).toUpperCase() + fieldName.slice(1) : 'Variant'; */}

          {/* <VariantFieldLabel title="Color" />
          <SelectField
            value={variantColor ? variantColor.label : 'Select a color'}
            onPress={() => setPicker('variantColor')}
            leadingSwatch={variantColor?.color}
          />
          <VariantFieldLabel title={variantCtx.sizeFieldLabel} />
          <SelectField
            value={variantSize || variantCtx.sizePlaceholder}
            onPress={() => setPicker('variantSize')}
          />
          <VariantFieldLabel title={variantCtx.materialFieldLabel} optional />
          <SelectField
            value={variantMaterial || variantCtx.materialPlaceholder}
            onPress={() => setPicker('variantMaterial')}
          />
          <VariantFieldLabel title="Stock" />
          <TextInput
            style={styles.input}
            placeholder="Enter variant stock"
            placeholderTextColor="#9CA3AF"
            keyboardType="number-pad"
            value={variantStock}
            onChangeText={handleVariantStockChange}
          /> */}

          <VariantFieldLabel title="Quantity" />
          <TextInput
            style={styles.input}
            placeholder="Enter variant quantity"
            placeholderTextColor="#9CA3AF"
            value={variantStock}
            onChangeText={handleVariantStockChange}
          />

          <VariantFieldLabel title="Variant price" />
          <NairaInput
            value={variantPrice}
            onChangeText={handleVariantPriceChange}
            placeholder="Enter variant price"
          />

          {variantError ? (
            <Text style={styles.variantErrorText}>{variantError}</Text>
          ) : null}

          <View style={styles.rowBtnWrap}>
            <TouchableOpacity
              style={[
                styles.addVariantBtn,
                !canAddVariant && styles.addVariantBtnDisabled,
              ]}
              activeOpacity={0.88}
              onPress={handleSaveVariant}
            >
              <Text
                style={[
                  styles.addVariantBtnText,
                  !canAddVariant && styles.addVariantBtnTextDisabled,
                ]}
              >
                Add variant
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.clearBtn}
              activeOpacity={0.88}
              onPress={clearVariantFields}
            >
              <Text style={styles.clearBtnText}>Clear fields</Text>
            </TouchableOpacity>
          </View>

          {savedVariants.length > 0 ? (
            <View style={styles.savedVariants}>
              {savedVariants.map((variant, index) => (
                <View style={styles.savedVariantCard} key={variant.id}>
                  <View style={styles.savedVariantCardTop}>
                    <Text style={styles.savedVariantTitle}>
                      Variant {index + 1}
                    </Text>
                    <View style={styles.savedVariantActions}>
                    <TouchableOpacity
                      style={styles.savedVariantEditBtn}
                      onPress={() => openVariantEditor(variant)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Edit variant"
                      activeOpacity={0.85}
                    >
                      <Text style={styles.savedVariantEditText}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.savedVariantDeleteBtn}
                      onPress={() => handleDeleteVariant(variant.id)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Delete variant"
                      activeOpacity={0.85}
                    >
                      <Text style={styles.savedVariantDeleteText}>Delete</Text>
                    </TouchableOpacity>
                    </View>
                  </View>
                  <View style={styles.savedVariantGrid}>
                    {chunkArray(
                      variant.details.filter(detail => {
                        const label = String(detail?.label ?? '').trim().toLowerCase();
                        return label !== 'shoe size' && label !== 'shoe sizes';
                      }),
                      4,
                    ).map((row, rowIndex) => (
                      <View
                        style={styles.savedVariantGridRow}
                        key={`${variant.id}-row-${rowIndex}`}
                      >
                        {row.map(detail => (
                          <View
                            style={[
                              styles.savedVariantCell,
                              row.length === 1
                                ? styles.savedVariantCellQuarter
                                : styles.savedVariantCellFlex,
                            ]}
                            key={`${variant.id}-${detail.label}`}
                          >
                            <Text style={styles.savedVariantCellLabel}>
                              {String(detail.label).toUpperCase()}
                            </Text>
                            <Text
                              style={styles.savedVariantCellValue}
                              numberOfLines={2}
                            >
                              {detail.value}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        {/* <View style={styles.card}>
          <Text style={styles.sectionTitle}>Pricing</Text>
          <Text style={styles.label}>Price</Text>
          <NairaInput
            value={price}
            onChangeText={setPrice}
            placeholder="Product price"
          />
          {price.trim().length > 0 && !isPriceValid ? (
            <Text style={styles.errorText}>Enter a valid price.</Text>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Inventory</Text>
          <Text style={styles.label}>Quantity</Text>
          <View style={styles.inventoryRow}>
            <TextInput
              style={styles.qtyInput}
              keyboardType="number-pad"
              value={quantity}
              onChangeText={setQuantity}
            />
          </View>
          <CheckRow
            label="Continue selling when out of stock"
            checked={continueSelling}
            onToggle={() => setContinueSelling(v => !v)}
          />
        </View> */}

        <View style={styles.card}>
          <View style={styles.bulkHeader}>
            <View style={styles.bulkHeaderCopy}>
              <Text style={styles.sectionTitle}>Bulk discounts</Text>
              <Text style={styles.bulkHint}>
                Enter the discounted price per item for that quantity. We calculate the pack total for
                you. Minimum quantity starts at 2.
              </Text>
            </View>
            <CheckRow
              label="Enable bulk discounts"
              checked={bulkEnabled}
              onToggle={() => setBulkEnabled(value => !value)}
            />
          </View>
          {bulkEnabled ? (
            <>
              {bulkTiers.map((tier, index) => {
                const qty = Number(String(tier.minQty).replace(/[^\d]/g, ''));
                const each = resolveBulkUnitPrice(tier);
                const total = qty > 0 && Number.isFinite(each) && each > 0 ? each * qty : 0;
                return (
                  <View key={tier.id} style={styles.bulkTier}>
                    <View style={styles.bulkTierHeader}>
                      <Text style={styles.bulkTierTitle}>Price tier {index + 1}</Text>
                      {bulkTiers.length > 1 ? (
                        <TouchableOpacity
                          onPress={() =>
                            setBulkTiers(current => current.filter(item => item.id !== tier.id))
                          }
                          hitSlop={8}
                          accessibilityLabel={`Remove price tier ${index + 1}`}
                        >
                          <Icon name="trash-outline" size={18} color="#DC2626" />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                    <View style={styles.row}>
                      <View style={styles.half}>
                        <Text style={styles.dimLabel}>Minimum quantity</Text>
                        <TextInput
                          style={[styles.input, tierQtyTooLow(tier) && styles.inputError]}
                          keyboardType="number-pad"
                          value={tier.minQty}
                          onChangeText={text =>
                            setBulkTiers(current =>
                              current.map(item =>
                                item.id === tier.id
                                  ? { ...item, minQty: text.replace(/[^\d]/g, '') }
                                  : item,
                              ),
                            )
                          }
                          placeholder="2"
                          placeholderTextColor="#9CA3AF"
                        />
                        {tierQtyTooLow(tier) ? (
                          <Text style={styles.errorText}>Bulk purchase must start from 2</Text>
                        ) : null}
                      </View>
                      <View style={styles.half}>
                        <Text style={styles.dimLabel}>Price per item (₦)</Text>
                        <TextInput
                          style={styles.input}
                          keyboardType="decimal-pad"
                          value={tier.unitPrice}
                          onChangeText={text =>
                            setBulkTiers(current =>
                              current.map(item =>
                                item.id === tier.id
                                  ? { ...item, unitPrice: text.replace(/[^\d.]/g, '') }
                                  : item,
                              ),
                            )
                          }
                          placeholder="1800"
                          placeholderTextColor="#9CA3AF"
                        />
                      </View>
                    </View>
                    {total > 0 ? (
                      <Text style={styles.bulkEach}>
                        Customers pay {formatBulkNaira(total)} total for {qty}{' '}
                        {qty === 1 ? 'item' : 'items'}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
              <TouchableOpacity
                style={styles.bulkAdd}
                onPress={() => {
                  if (bulkTiers.some(tierQtyTooLow)) {
                    Alert.alert('Minimum quantity', 'Bulk purchase must start from 2');
                    return;
                  }
                  setBulkTiers(current => {
                    const highest = current.reduce(
                      (max, tier) => Math.max(max, Number(tier.minQty) || 0),
                      1,
                    );
                    return [...current, newBulkTier(highest + 1)];
                  });
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.bulkAddText}>+ Add another price tier</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Shipping (Optional)</Text>
          <CheckRow
            label="Fragile (Is this product fragile.)"
            checked={fragile}
            onToggle={() => setFragile(v => !v)}
          />

          <Text style={[styles.label, styles.spaceTop]}>Weight</Text>
          <SuffixInput
            value={weightKg}
            onChangeText={setWeightKg}
            suffix="kg"
          />

          <Text style={[styles.label, styles.spaceTop]}>
            Dimension (Optional)
          </Text>
          <View style={styles.row}>
            <View style={styles.third}>
              <Text style={styles.dimLabel}>Length</Text>
              <SuffixInput
                value={lengthCm}
                onChangeText={setLengthCm}
                suffix="cm"
              />
            </View>
            <View style={styles.third}>
              <Text style={styles.dimLabel}>Width</Text>
              <SuffixInput
                value={widthCm}
                onChangeText={setWidthCm}
                suffix="cm"
              />
            </View>
            <View style={styles.third}>
              <Text style={styles.dimLabel}>Height</Text>
              <SuffixInput
                value={heightCm}
                onChangeText={setHeightCm}
                suffix="cm"
              />
            </View>
          </View>
        </View>
      </ScrollView>

      <View
        style={[styles.saveBar, { paddingBottom: Math.max(insets.bottom, 12) }]}
      >
        <TouchableOpacity
          style={[
            styles.primaryBtnBar,
            (mediaUploading || saveSubmitting) && styles.primaryBtnDisabled,
          ]}
          onPress={mediaUploading ? undefined : onSave}
          activeOpacity={0.88}
          disabled={mediaUploading || saveSubmitting}
        >
          <Text style={styles.primaryBtnText}>Save</Text>
        </TouchableOpacity>
      </View>
      {mediaUploading ? (
        <View style={styles.uploadOverlay}>
          <ActivityIndicator size="large" color="#FFFFFF" />
          <Text style={styles.uploadOverlayText}>Uploading images…</Text>
        </View>
      ) : null}
      <Modal
        transparent
        visible={editingVariantId != null}
        animationType="slide"
        onRequestClose={closeVariantEditor}
      >
        <View style={styles.sheetRoot}>
          <Pressable style={styles.sheetBackdrop} onPress={closeVariantEditor} />
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={[styles.sheetCard, { paddingBottom: insets.bottom + 14, maxHeight: '85%' }]}
          >
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={styles.sheetTitle}>Edit variant</Text>
              <Text style={styles.variantFormHint}>
                Quantity and variant price are required. Color, size, and material are optional.
              </Text>
              {dynamicVariantEntries.map(([fieldKey, fieldOptions]) => {
                if (!Array.isArray(fieldOptions) || fieldOptions.length === 0) return null;
                const displayLabel = formatMvpCategoryLabel(fieldKey);
                const selectedValue =
                  fieldKey === 'color'
                    ? variantColor?.label
                    : fieldKey === 'size'
                      ? variantSize
                      : fieldKey === 'material'
                        ? variantMaterial
                        : dynamicVariantValues[fieldKey];
                return (
                  <View key={`edit-${fieldKey}`}>
                    <VariantFieldLabel title={displayLabel} optional />
                    <SelectField
                      value={
                        selectedValue
                          ? String(selectedValue)
                          : `Select a ${displayLabel.toLowerCase()}`
                      }
                      onPress={() => setPicker(fieldKey)}
                    />
                  </View>
                );
              })}
              <VariantFieldLabel title="Quantity" />
              <TextInput
                style={styles.input}
                placeholder="Enter variant quantity"
                placeholderTextColor="#9CA3AF"
                value={variantStock}
                onChangeText={handleVariantStockChange}
              />
              <VariantFieldLabel title="Variant price" />
              <NairaInput
                value={variantPrice}
                onChangeText={handleVariantPriceChange}
                placeholder="Enter variant price"
              />
              {variantError ? (
                <Text style={styles.variantErrorText}>{variantError}</Text>
              ) : null}
              <TouchableOpacity
                style={[styles.addVariantBtn, !canAddVariant && styles.addVariantBtnDisabled]}
                activeOpacity={0.88}
                onPress={handleSaveVariant}
              >
                <Text style={[styles.addVariantBtnText, !canAddVariant && styles.addVariantBtnTextDisabled]}>
                  Save variant
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
        {/* Must be nested: a sibling Modal cannot present over this one on iOS. */}
        <OptionPickerModal
          visible={editingVariantId != null && picker !== null}
          title={optionPickerProps.title}
          options={optionPickerProps.options}
          formatLabel={optionPickerProps.formatLabel}
          swatchByValue={optionPickerProps.swatchByValue}
          onSelect={handlePickerSelect}
          onClose={() => setPicker(null)}
          insetBottom={insets.bottom}
        />
      </Modal>
      <Modal transparent visible={showValidationModal} animationType="fade">
        <View style={styles.modalRoot}>
          <View style={styles.validationModalCard}>
            <Text style={styles.validationTitle}>Complete the form</Text>
            <Text style={styles.validationText}>
              These required fields are empty:
            </Text>
            {missingRequiredFields.map(field => (
              <Text key={field} style={styles.validationText}>
                • {field}
              </Text>
            ))}
            <TouchableOpacity
              style={styles.validationOkBtn}
              onPress={() => setShowValidationModal(false)}
              activeOpacity={0.88}
            >
              <Text style={styles.validationOkText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <OptionPickerModal
        visible={editingVariantId == null && picker !== null}
        title={optionPickerProps.title}
        options={optionPickerProps.options}
        formatLabel={optionPickerProps.formatLabel}
        swatchByValue={optionPickerProps.swatchByValue}
        onSelect={handlePickerSelect}
        onClose={() => setPicker(null)}
        insetBottom={insets.bottom}
      />

      <Modal transparent visible={showFinishSheet} animationType="slide">
        <View style={styles.sheetRoot}>
          <Pressable
            style={styles.sheetBackdrop}
            onPress={() => setShowFinishSheet(false)}
          />
          <View
            style={[styles.sheetCard, { paddingBottom: insets.bottom + 14 }]}
          >
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Finish & save</Text>
              <TouchableOpacity
                onPress={() => setShowFinishSheet(false)}
                hitSlop={8}
              >
                <Icon name="close" size={22} color="#111111" />
              </TouchableOpacity>
            </View>
            {/* <Text style={styles.sheetHint}>
              Add brand and how you deliver. We'll validate the full product
              when you continue.
            </Text>
            <Text style={styles.label}>Product organization</Text>
            <TextInput
              style={styles.input}
              placeholder="Brand name (manufacturer)"
              placeholderTextColor="#9CA3AF"
              value={brandName}
              onChangeText={setBrandName}
            /> */}
            <Text style={[styles.label, styles.spaceTop]}>
              Delivery methods
            </Text>
            <CheckRow
              label="Allow customers to pick up orders from your location"
              checked={allowPickup}
              onToggle={() => setAllowPickup(v => !v)}
            />
            <CheckRow
              label="Deliver orders to the customer's address"
              checked={allowDelivery}
              onToggle={() => setAllowDelivery(v => !v)}
            />
            <TouchableOpacity
              style={[
                styles.primaryBtn,
                saveSubmitting && styles.primaryBtnDisabled,
              ]}
              onPress={() => {
                if (!saveSubmitting) onContinueFinalSave();
              }}
              activeOpacity={0.88}
              disabled={saveSubmitting}
            >
              {saveSubmitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Continue</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

/**
 * @param {{ title: string; optional?: boolean }} p
 */
function VariantFieldLabel({ title, optional }) {
  return (
    <View style={styles.variantLabelRow}>
      <Text style={styles.variantLabelTitle}>{title}</Text>
      <View
        style={[
          styles.variantLabelBadge,
          optional
            ? styles.variantLabelBadgeOptional
            : styles.variantLabelBadgeRequired,
        ]}
      >
        <Text
          style={[
            styles.variantLabelBadgeText,
            optional
              ? styles.variantLabelBadgeTextOptional
              : styles.variantLabelBadgeTextRequired,
          ]}
        >
          {optional ? 'Optional' : 'Required'}
        </Text>
      </View>
    </View>
  );
}

/**
 * @param {{ value: string; onPress: () => void; disabled?: boolean; leadingSwatch?: string }} p
 */
function SelectField({ value, onPress, disabled, leadingSwatch, invalid }) {
  return (
    <TouchableOpacity
      style={[
        styles.selectField,
        disabled && styles.selectFieldDisabled,
        invalid && styles.inputError,
      ]}
      onPress={disabled ? undefined : onPress}
      activeOpacity={disabled ? 1 : 0.88}
      disabled={disabled}
      accessibilityState={{ disabled: Boolean(disabled) }}
    >
      <View style={styles.selectFieldLeft}>
        {leadingSwatch ? (
          <View
            style={[
              styles.selectSwatch,
              { backgroundColor: leadingSwatch },
              leadingSwatch.toLowerCase() === '#ffffff' &&
                styles.selectSwatchLight,
            ]}
          />
        ) : null}
        <Text
          style={[styles.selectText, disabled && styles.selectTextDisabled]}
          numberOfLines={1}
        >
          {value}
        </Text>
      </View>
      <Icon
        name="chevron-down"
        size={18}
        color={disabled ? '#111111' : '#00926e'}
        style={{ opacity: disabled ? 0.35 : 1 }}
      />
    </TouchableOpacity>
  );
}

/**
 * @param {{
 *   visible: boolean;
 *   title: string;
 *   options: string[];
 *   formatLabel: (raw: string) => string;
 *   swatchByValue?: Record<string, string>;
 *   onSelect: (raw: string) => void;
 *   onClose: () => void;
 *   insetBottom: number;
 * }} p
 */
function OptionPickerModal({
  visible,
  title,
  options,
  formatLabel,
  swatchByValue,
  onSelect,
  onClose,
  insetBottom,
}) {
  return (
    <Modal
      transparent
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.pickerModalRoot}>
        <Pressable
          style={styles.pickerBackdrop}
          onPress={onClose}
          accessibilityLabel="Dismiss picker"
        />
        <View
          style={[
            styles.pickerSheet,
            { paddingBottom: Math.max(insetBottom, 16) + 12 },
          ]}
        >
          <View style={styles.pickerSheetHeader}>
            <Text style={styles.pickerSheetTitle}>{title}</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={10}
              accessibilityLabel="Close"
            >
              <Icon name="close" size={24} color="#111111" />
            </TouchableOpacity>
          </View>
          <FlatList
            data={options}
            keyExtractor={(item, index) => `${item}-${index}`}
            keyboardShouldPersistTaps="handled"
            style={styles.pickerList}
            renderItem={({ item }) => {
              const swatch = swatchByValue?.[item];
              return (
                <Pressable
                  style={({ pressed }) => [
                    styles.pickerRow,
                    pressed && styles.pickerRowPressed,
                  ]}
                  onPress={() => {
                    onSelect(item);
                    onClose();
                  }}
                >
                  <View style={styles.pickerRowInner}>
                    {swatch ? (
                      <View
                        style={[
                          styles.pickerSwatch,
                          { backgroundColor: swatch },
                          String(swatch).toLowerCase() === '#ffffff' &&
                            styles.pickerSwatchLight,
                        ]}
                      />
                    ) : null}
                    <Text style={styles.pickerRowText}>
                      {formatLabel(item)}
                    </Text>
                  </View>
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <Text style={styles.pickerEmpty}>
                No options for this selection.
              </Text>
            }
          />
        </View>
      </View>
    </Modal>
  );
}

function CheckRow({ label, checked, onToggle }) {
  return (
    <TouchableOpacity
      style={styles.checkRow}
      onPress={onToggle}
      activeOpacity={0.88}
    >
      <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
        {checked ? <Icon name="checkmark" size={14} color="#FFFFFF" /> : null}
      </View>
      <Text style={styles.checkLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

function NairaInput({ value, onChangeText, placeholder }) {
  return (
    <View style={styles.currencyWrap}>
      <Text style={styles.currencySymbol}>₦</Text>
      <TextInput
        style={styles.currencyInput}
        placeholder={placeholder}
        placeholderTextColor="#9CA3AF"
        keyboardType="decimal-pad"
        value={value}
        onChangeText={onChangeText}
      />
    </View>
  );
}

function SuffixInput({ value, onChangeText, suffix }) {
  return (
    <View style={styles.suffixWrap}>
      <TextInput
        style={styles.suffixInput}
        keyboardType="decimal-pad"
        value={value}
        onChangeText={onChangeText}
      />
      <View style={styles.suffixBadge}>
        <Text style={styles.suffixText}>{suffix}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F4F5F7',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    marginBottom: 8,
  },
  backHit: {
    padding: 4,
    width: 40,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '800',
    color: '#111111',
  },
  headerSpacer: {
    width: 40,
  },
  scrollFlex: {
    flex: 1,
  },
  scroll: {
    paddingHorizontal: 8,
    paddingTop: 12,
  },
  saveBar: {
    paddingTop: 10,
    paddingHorizontal: 8,
    backgroundColor: '#F4F5F7',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
  },
  primaryBtnBar: {
    backgroundColor: '#111111',
    paddingVertical: 16,
    borderRadius: 7,
    alignItems: 'center',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#F0F2F4',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#3F3F46',
    marginBottom: 10,
  },
  bulkHeader: { marginBottom: 4 },
  bulkHint: { fontSize: 13, lineHeight: 18, color: '#6B7280', marginBottom: 8 },
  bulkTier: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 7,
    padding: 12,
  },
  bulkTierHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  bulkTierTitle: { fontSize: 15, fontWeight: '700', color: '#111111' },
  bulkEach: { marginTop: 8, fontSize: 13, color: '#374151' },
  bulkAdd: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 7,
    paddingVertical: 12,
    alignItems: 'center',
  },
  bulkAddText: { fontSize: 15, fontWeight: '600', color: '#111111' },
  labelError: {
    color: '#DC2626',
  },
  inputError: {
    borderColor: '#DC2626',
  },
  mediaBoxError: {
    borderColor: '#DC2626',
  },
  cardError: {
    borderColor: '#DC2626',
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 8,
  },
  infoText: {
    marginTop: 6,
    fontSize: 12,
    color: '#6B7280',
    lineHeight: 18,
  },
  infoPrefix: {
    color: '#5B6470',
    fontWeight: '700',
    fontStyle: 'italic',
  },
  infoTextItalic: {
    color: '#6B7280',
    fontStyle: 'italic',
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 7,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 16,
    color: '#111111',
  },
  descriptionInput: {
    minHeight: 100,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111111',
    marginTop: 6,
  },
  toolbarRow: {
    flexDirection: 'row',
    gap: 18,
    marginTop: 4,
    marginBottom: 6,
  },
  mediaBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#D6D9DE',
    borderRadius: 7,
    paddingVertical: 16,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  mediaBtnsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  mediaBtnActive: {
    backgroundColor: '#111111',
    borderRadius: 7,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  mediaBtnDisabled: {
    opacity: 0.45,
  },
  mediaBtnGhost: {
    borderRadius: 7,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#F6F7F9',
  },
  mediaBtnActiveText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  mediaBtnGhostText: {
    color: '#565D67',
    fontSize: 13,
    fontWeight: '600',
  },
  mediaHint: {
    marginTop: 8,
    fontSize: 13,
    color: '#6B7280',
  },
  uploadedMediaGrid: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  uploadedMediaCard: {
    width: 100,
    height: 100,
    borderRadius: 7,
    overflow: 'hidden',
    backgroundColor: '#F3F4F6',
    marginTop: 12,
  },
  uploadedMediaImage: {
    width: '100%',
    height: '100%',
  },
  uploadedMediaRemove: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 7,
    padding: 2,
  },
  selectField: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 7,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectText: {
    color: '#111111',
    fontSize: 16,
  },
  selectFieldDisabled: {
    opacity: 0.5,
  },
  selectTextDisabled: {
    opacity: 0.65,
  },
  selectFieldLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginRight: 8,
  },
  selectSwatch: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#CCCCCC',
  },
  selectSwatchLight: {
    borderWidth: 1,
    borderColor: '#CCCCCC',
  },
  variantFormHint: {
    fontSize: 13,
    color: '#6B7280',
    lineHeight: 18,
    marginBottom: 4,
  },
  variantLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    marginBottom: 8,
  },
  variantLabelTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
  },
  variantLabelBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  variantLabelBadgeOptional: {
    backgroundColor: '#F3F4F6',
  },
  variantLabelBadgeRequired: {
    backgroundColor: '#E0F4EE',
  },
  variantLabelBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  variantLabelBadgeTextOptional: {
    color: '#6B7280',
  },
  variantLabelBadgeTextRequired: {
    color: '#00926e',
  },
  variantErrorText: {
    marginTop: 8,
    fontSize: 14,
    color: '#B91C1C',
    fontWeight: '600',
  },
  savedVariants: {
    marginTop: 14,
    gap: 12,
  },
  savedVariantCard: {
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 7,
    padding: 14,
    backgroundColor: '#FFFFFF',
  },
  savedVariantCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  savedVariantActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  savedVariantTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#3F3F46',
  },
  savedVariantEditBtn: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
  },
  savedVariantEditText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
  },
  savedVariantDeleteBtn: {
    backgroundColor: '#FCE7E7',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
  },
  savedVariantDeleteText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#B91C1C',
  },
  uploadOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
  },
  uploadOverlayText: {
    marginTop: 16,
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  savedVariantGrid: {
    gap: 8,
  },
  savedVariantGridRow: {
    flexDirection: 'row',
    gap: 8,
  },
  savedVariantCell: {
    borderWidth: 1,
    borderColor: '#E8E8E8',
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    paddingHorizontal: 10,
    minHeight: 72,
    justifyContent: 'flex-start',
  },
  savedVariantCellFlex: {
    flex: 1,
    minWidth: 0,
  },
  savedVariantCellQuarter: {
    width: '24%',
    flexGrow: 0,
  },
  savedVariantCellLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9CA3AF',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  savedVariantCellValue: {
    fontSize: 15,
    fontWeight: '600',
    color: '#18181B',
  },
  pickerModalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  pickerBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  pickerSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    paddingHorizontal: 16,
    paddingTop: 12,
    maxHeight: '72%',
  },
  pickerSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  pickerSheetTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111111',
  },
  pickerList: {
    flexGrow: 0,
    maxHeight: 400,
  },
  pickerRow: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(0,0,0,0.08)',
  },
  pickerRowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pickerSwatch: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#CCCCCC',
  },
  pickerSwatchLight: {
    borderWidth: 1,
    borderColor: '#CCCCCC',
  },
  pickerRowPressed: {
    backgroundColor: '#E0F4EE',
  },
  pickerRowText: {
    fontSize: 16,
    color: '#111111',
  },
  pickerEmpty: {
    paddingVertical: 24,
    textAlign: 'center',
    color: '#00926e',
    fontSize: 15,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  half: {
    flex: 1,
  },
  fullWidthField: {
    flex: 1,
    width: '100%',
  },
  third: {
    flex: 1,
  },
  optionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  optionHeaderText: {
    fontSize: 14,
    color: '#52525B',
  },
  currencyWrap: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 7,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  currencySymbol: {
    fontSize: 18,
    color: '#1F2937',
    marginRight: 8,
  },
  currencyInput: {
    flex: 1,
    fontSize: 16,
    color: '#111111',
    paddingVertical: 10,
  },
  rowBtnWrap: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 10,
  },
  addVariantBtn: {
    flex: 1,
    borderRadius: 7,
    backgroundColor: '#111111',
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addVariantBtnDisabled: {
    backgroundColor: '#D6DBE2',
    opacity: 1,
  },
  addVariantBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  addVariantBtnTextDisabled: {
    color: '#9CA3AF',
  },
  clearBtn: {
    flex: 1,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  clearBtnText: {
    color: '#2F3540',
    fontSize: 16,
    fontWeight: '600',
  },
  inventoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  locationText: {
    flex: 1,
    fontSize: 28,
    color: '#0F172A',
  },
  qtyInput: {
    width: 80,
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#BFC4CD',
    borderRadius: 7,
    textAlign: 'center',
    fontSize: 18,
    color: '#111111',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    gap: 10,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: '#B5BAC3',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxChecked: {
    backgroundColor: '#111111',
    borderColor: '#111111',
  },
  checkLabel: {
    flex: 1,
    fontSize: 16,
    color: '#404A57',
  },
  suffixWrap: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#BFC4CD',
    borderRadius: 7,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
  },
  suffixInput: {
    flex: 1,
    fontSize: 16,
    color: '#111111',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  suffixBadge: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderLeftWidth: 1,
    borderLeftColor: '#BFC4CD',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
  },
  suffixText: {
    color: '#6B7280',
    fontSize: 15,
    fontWeight: '600',
  },
  dimLabel: {
    fontSize: 15,
    color: '#3F3F46',
    marginBottom: 4,
  },
  errorText: {
    marginTop: 6,
    color: '#DC2626',
    fontSize: 15,
  },
  spaceTop: {
    marginTop: 12,
  },
  primaryBtn: {
    marginTop: 14,
    backgroundColor: '#111111',
    paddingVertical: 16,
    borderRadius: 7,
    alignItems: 'center',
    minHeight: 52,
    justifyContent: 'center',
  },
  primaryBtnDisabled: {
    opacity: 0.75,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  modalRoot: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  validationModalCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    padding: 20,
  },
  validationTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111111',
    marginBottom: 10,
  },
  validationText: {
    fontSize: 16,
    lineHeight: 24,
    color: '#3F3F46',
  },
  validationOkBtn: {
    marginTop: 18,
    minHeight: 50,
    backgroundColor: '#111111',
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  validationOkText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  sheetRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    padding: 16,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    fontSize: 30,
    fontWeight: '800',
    color: '#111111',
  },
  sheetHint: {
    marginTop: 6,
    marginBottom: 12,
    color: '#52525B',
    fontSize: 14,
    lineHeight: 21,
  },
});
