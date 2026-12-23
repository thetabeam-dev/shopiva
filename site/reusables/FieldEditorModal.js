"use client";

import { useEffect, useState } from "react";
import { parseShopCategories, shopCategoryMatchKey } from "../lib/shopCategories";
import { scanProductDescription } from "../lib/productDescriptionScan";

const MAX_SHOP_CATEGORIES = 3;
const MAX_SHOP_DESCRIPTION = 300;

function categoryHasPublishedProduct(products, categoryName) {
  const wanted = shopCategoryMatchKey(categoryName);
  if (!wanted) return false;
  return (Array.isArray(products) ? products : []).some((product) => {
    const published =
      product?.is_published === true ||
      product?.isPublished === true ||
      ["active", "published"].includes(String(product?.status ?? "").trim().toLowerCase());
    return published && shopCategoryMatchKey(product?.category) === wanted;
  });
}

const overlayStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 100050,
  background: "rgba(0,0,0,0.55)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "16px",
};

const panelStyle = {
  background: "#fff",
  borderRadius: "12px",
  height: "fit-content",
  maxWidth: "420px",
  width: "100%",
  padding: "20px 22px",
  boxShadow: "0 12px 40px rgba(0,0,0,0.18)",
};

const inputStyle = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: "8px",
  border: "1px solid #ccc",
  fontSize: "14px",
  boxSizing: "border-box",
};

const actionsStyle = {
  display: "flex",
  justifyContent: "flex-end",
  gap: "10px",
  marginTop: "18px",
};

const btnSecondary = {
  padding: "8px 16px",
  borderRadius: "8px",
  border: "1px solid #ccc",
  background: "#fff",
  height: "fit-content",
  cursor: "pointer",
  fontSize: "14px",
  color: "#000"
};

const btnPrimary = {
  padding: "8px 16px",
  borderRadius: "8px",
  border: "none",
  height: "fit-content",
  background: "#005c45",
  color: "#fff",
  cursor: "pointer",
  fontSize: "14px",
  fontWeight: 600,
};

/**
 * Modal overlay: input type follows `mode` (category = JSON-backed select, etc.).
 */
export default function FieldEditorModal({
  open,
  onClose,
  mode,
  title,
  initialValue = "",
  onSave,
  options = null,
  placeholder = "",
  selectPlaceholder = "Select…",
  shopProducts = [],
  maxLength = 0,
  optionsError = "",
}) {
  const [value, setValue] = useState("");
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [fieldError, setFieldError] = useState("");
  const [knowMore, setKnowMore] = useState(null);

  useEffect(() => {
    if (!open) return;
    setFieldError("");
    if (mode === "categories" || mode === "category") {
      setSelectedCategories(parseShopCategories(initialValue));
      setKnowMore(null);
    }
    if (mode === "availability") {
      const v =
        initialValue === true ||
        initialValue === "true" ||
        initialValue === 1
          ? "true"
          : initialValue === false ||
              initialValue === "false" ||
              initialValue === 0
            ? "false"
            : "true";
      setValue(v);
      return;
    }
    setValue(
      initialValue != null && initialValue !== false && initialValue !== true
        ? String(initialValue)
        : ""
    );
  }, [open, initialValue, mode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const categoryOptions =
    mode === "category" || mode === "categories"
      ? Array.isArray(options) ? options : []
      : [];

  const isCategorySelected = (categoryValue) => {
    const wanted = shopCategoryMatchKey(categoryValue);
    return selectedCategories.some((item) => shopCategoryMatchKey(item) === wanted);
  };

  const toggleCategory = (categoryValue) => {
    const key = String(categoryValue ?? "").trim().toLowerCase();
    if (!key) return;
    const selected = isCategorySelected(key);
    if (!selected && selectedCategories.length >= MAX_SHOP_CATEGORIES) {
      setFieldError(`A shop can have at most ${MAX_SHOP_CATEGORIES} categories. Remove one before adding another.`);
      return;
    }
    if (selected && categoryHasPublishedProduct(shopProducts, key)) {
      setFieldError("This category still has a published product. Delete that product before you can remove the category.");
      return;
    }
    setFieldError("");
    setSelectedCategories((current) =>
      selected
        ? current.filter((item) => shopCategoryMatchKey(item) !== shopCategoryMatchKey(key))
        : [...current, key],
    );
  };

  const handleSave = async () => {
    if (mode === "categories" || mode === "category") {
      if (selectedCategories.length === 0) {
        setFieldError("Select at least one category.");
        return;
      }
      try {
        await Promise.resolve(onSave?.(selectedCategories));
        onClose();
      } catch (e) {
        console.error(e);
        setFieldError(e instanceof Error ? e.message : "Could not save categories.");
      }
      return;
    }
    if (mode === "select" && !String(value).trim()) {
      return;
    }
    if (mode === "textarea") {
      const next = String(value ?? "").trim();
      const limit = maxLength > 0 ? maxLength : 0;
      const clipped = limit ? next.slice(0, limit) : next;
      if (clipped && !scanProductDescription(clipped).isAllowed) {
        setFieldError(
          "Sharing personal contact details or external links in your shop description is not allowed on DeeDyte. Keep buyer contact on the platform.",
        );
        return;
      }
      try {
        await Promise.resolve(onSave?.(clipped));
        onClose();
      } catch (e) {
        console.error(e);
        setFieldError(e instanceof Error ? e.message : "Could not save.");
      }
      return;
    }
    try {
      if (mode === "availability") {
        await Promise.resolve(onSave?.(value === "true"));
      } else {
        await Promise.resolve(onSave?.(value));
      }
      onClose();
    } catch (e) {
      console.error(e);
      setFieldError(e instanceof Error ? e.message : "Could not save.");
    }
  };

  let field = null;
  if (mode === "categories" || mode === "category") {
    const knowMoreTypes = String(knowMore?.productTypes ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    field = (
      <>
        <p style={{ margin: "0 0 10px", color: "#555", fontSize: 13 }}>
          Select up to {MAX_SHOP_CATEGORIES} categories this shop sells.
        </p>
        {categoryOptions.length === 0 ? (
          <p style={{ margin: 0, color: "#555", fontSize: 13 }}>
            {optionsError || "No categories available."}
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320, overflow: "auto" }}>
            {categoryOptions.map((o) => {
              const selected = isCategorySelected(o.value);
              const types = String(o.productTypes ?? "")
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean);
              return (
                <div
                  key={o.value}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "10px 12px",
                    border: selected ? "1px solid #005c45" : "1px solid #e5e7eb",
                    borderRadius: 8,
                    background: selected ? "#f0f9f6" : "#fff",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => toggleCategory(o.value)}
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "flex-start",
                      gap: 8,
                      border: "none",
                      background: "transparent",
                      padding: 0,
                      margin: 0,
                      height: "auto",
                      width: "auto",
                      cursor: "pointer",
                      fontSize: 14,
                      color: "#111",
                      textAlign: "left",
                    }}
                  >
                    {o.label}
                  </button>
                  {types.length > 0 ? (
                    <button
                      type="button"
                      aria-label={`Product types in ${o.label}`}
                      title={`What ${o.label} contains`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setKnowMore({ label: o.label, productTypes: o.productTypes });
                      }}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: "50%",
                        border: "1px solid #d1d5db",
                        background: "#fff",
                        color: "#6b7280",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: 0,
                        flexShrink: 0,
                        fontSize: 14,
                        fontWeight: 700,
                      }}
                    >
                      i
                    </button>
                  ) : null}
                  {selected ? (
                    <span
                      aria-label={`${o.label} selected`}
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: "50%",
                        background: "#005c45",
                        color: "#fff",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 13,
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      ✓
                    </span>
                  ) : (
                    <span style={{ width: 22, height: 22, flexShrink: 0 }} />
                  )}
                </div>
              );
            })}
          </div>
        )}
        {knowMore ? (
          <div
            style={{
              marginTop: 12,
              border: "1px solid #e5e7eb",
              borderRadius: 8,
              padding: "12px 14px",
              background: "#f9fafb",
            }}
          >
            <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#111" }}>{knowMore.label}</p>
            <p style={{ margin: "4px 0 8px", fontSize: 13, color: "#6b7280" }}>
              {knowMoreTypes.length} product {knowMoreTypes.length === 1 ? "type" : "types"} in this category
            </p>
            <div style={{ maxHeight: 160, overflow: "auto" }}>
              {knowMoreTypes.map((type) => (
                <p key={type} style={{ margin: "0 0 6px", fontSize: 14, color: "#111" }}>
                  {type}
                </p>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setKnowMore(null)}
              style={{
                marginTop: 4,
                border: "none",
                background: "transparent",
                color: "#005c45",
                fontWeight: 700,
                cursor: "pointer",
                padding: 0,
                height: "auto",
                width: "auto",
              }}
            >
              Got it
            </button>
          </div>
        ) : null}
        {fieldError ? (
          <p style={{ margin: "10px 0 0", color: "#b91c1c", fontSize: 13 }}>{fieldError}</p>
        ) : null}
      </>
    );
  } else if (mode === "select") {
    const opts = mode === "category" ? categoryOptions : options ?? [];
    field = (
      <>
        <select
          value={value}
          onChange={(e) => setValue(e.target.value)}
          style={inputStyle}
          aria-label={title || "Select option"}
        >
          <option value="">{selectPlaceholder}</option>
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </>
    );
  } else if (mode === "textarea") {
    field = (
      <>
        <textarea
          value={value}
          onChange={(e) => {
            const next = maxLength > 0 ? e.target.value.slice(0, maxLength) : e.target.value;
            setValue(next);
            if (fieldError) setFieldError("");
          }}
          placeholder={placeholder}
          rows={5}
          maxLength={maxLength > 0 ? maxLength : undefined}
          style={{ ...inputStyle, resize: "vertical", minHeight: "100px" }}
          aria-label={title || "Text"}
        />
        {maxLength > 0 ? (
          <p style={{ margin: "6px 0 0", color: "#666", fontSize: 12 }}>
            {String(value).length}/{maxLength}
          </p>
        ) : null}
        {fieldError ? (
          <p style={{ margin: "10px 0 0", color: "#b91c1c", fontSize: 13 }}>{fieldError}</p>
        ) : null}
      </>
    );
  } else if (mode === "availability") {
    field = (
      <>
        <select
          value={value}
          onChange={(e) => setValue(e.target.value)}
          style={inputStyle}
          aria-label={title || "Availability"}
        >
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </>
    );
  } else {
    field = (
      <>
        <input
          type="text"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (fieldError) setFieldError("");
          }}
          placeholder={placeholder}
          style={inputStyle}
          aria-label={title || "Text"}
        />
        {fieldError ? (
          <p style={{ margin: "10px 0 0", color: "#b91c1c", fontSize: 13 }}>{fieldError}</p>
        ) : null}
      </>
    );
  }

  return (
    <div
      style={overlayStyle}
      role="dialog"
      aria-modal="true"
      aria-labelledby="field-editor-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div style={panelStyle} onClick={(e) => e.stopPropagation()}>
        <h3
          id="field-editor-title"
          style={{ margin: "0 0 16px", fontSize: "17px", color: "#111" }}
        >
          {title || "Edit"}
        </h3>
        {field}
        <div style={actionsStyle}>
          <button type="button" style={btnSecondary} onClick={onClose}>
            Cancel
          </button>
          <button type="button" style={btnPrimary} onClick={handleSave}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
