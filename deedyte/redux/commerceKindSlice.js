import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  COMMERCE_KIND_EDIBLE,
  COMMERCE_KIND_NON_EDIBLE,
  EDIBLES_SECTION_ENABLED,
} from '../src/utils/commerceKind';

const STORAGE_KEY = '@deedyte/customer_commerce_kind';

function normalizeKind(value) {
  if (!EDIBLES_SECTION_ENABLED) return COMMERCE_KIND_NON_EDIBLE;
  return value === COMMERCE_KIND_NON_EDIBLE ? COMMERCE_KIND_NON_EDIBLE : COMMERCE_KIND_EDIBLE;
}

export const hydrateCommerceKind = createAsyncThunk('commerceKind/hydrate', async () => {
  if (!EDIBLES_SECTION_ENABLED) return COMMERCE_KIND_NON_EDIBLE;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return normalizeKind(raw);
  } catch {
    return COMMERCE_KIND_EDIBLE;
  }
});

export const setCommerceKind = createAsyncThunk(
  'commerceKind/set',
  async (/** @type {string} */ next) => {
    const kind = normalizeKind(next);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, kind);
    } catch {
      // Keep in-memory selection even if persistence fails.
    }
    return kind;
  },
);

const commerceKindSlice = createSlice({
  name: 'commerceKind',
  initialState: {
    kind: EDIBLES_SECTION_ENABLED ? COMMERCE_KIND_EDIBLE : COMMERCE_KIND_NON_EDIBLE,
    hydrated: false,
  },
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(hydrateCommerceKind.fulfilled, (state, action) => {
        state.kind = normalizeKind(action.payload);
        state.hydrated = true;
      })
      .addCase(hydrateCommerceKind.rejected, (state) => {
        state.hydrated = true;
      })
      .addCase(setCommerceKind.fulfilled, (state, action) => {
        state.kind = normalizeKind(action.payload);
        state.hydrated = true;
      });
  },
});

export const selectCommerceKind = (state) =>
  normalizeKind(state?.commerceKind?.kind);

export default commerceKindSlice.reducer;
