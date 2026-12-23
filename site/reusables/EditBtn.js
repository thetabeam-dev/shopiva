"use client";

import { useState } from "react";
import editSvg from "../svgs/edit-svgrepo-com.svg";
import FieldEditorModal from "./FieldEditorModal";
import VerificationDocumentModal from "./VerificationDocumentModal";
import BvnVerificationModal from "./BvnVerificationModal";
import PolicyClauseModal from "./PolicyClauseModal";
import BusinessAvailabilityModal from "./BusinessAvailabilityModal";
import Image from "next/image";

/**
 * Same modal modes as {@link AddBtn}; renders edit icon instead of +.
 */
export default function EditBtn({
  mode,
  title,
  initialValue,
  onSave,
  options,
  placeholder,
  selectPlaceholder,
  action,
  shopId,
  onComplete,
  verificationDocKey,
  policies,
  policyTarget,
  helpText,
  bvnInitialLast4,
  initialBusinessAvailability,
  shopProducts,
  maxLength,
  optionsError,
}) {
  const [open, setOpen] = useState(false);

  const handleClick = () => {
    if (mode) {
      setOpen(true);
      return;
    }
    (action ?? (() => {}))();
  };

  let modal = null;
  if (mode === "verificationUpload") {
    modal = (
      <VerificationDocumentModal
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        shopId={shopId}
        docKey={verificationDocKey}
        onComplete={onComplete}
        helpText={helpText}
      />
    );
  } else if (mode === "bvn") {
    modal = (
      <BvnVerificationModal
        open={open}
        onClose={() => setOpen(false)}
        shopId={shopId}
        onComplete={onComplete}
        initialLast4={bvnInitialLast4}
      />
    );
  } else if (mode === "businessAvailability") {
    modal = (
      <BusinessAvailabilityModal
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        initialBusinessAvailability={initialBusinessAvailability}
        onSave={onSave}
      />
    );
  } else if (mode === "policyBuilder") {
    modal = (
      <PolicyClauseModal
        open={open}
        onClose={() => setOpen(false)}
        shopId={shopId}
        policies={policies}
        policyTarget={policyTarget}
        onComplete={onComplete}
      />
    );
  } else if (mode) {
    modal = (
      <FieldEditorModal
        open={open}
        onClose={() => setOpen(false)}
        mode={mode}
        title={title}
        initialValue={initialValue}
        onSave={onSave}
        options={options}
        placeholder={placeholder}
        selectPlaceholder={selectPlaceholder}
        shopProducts={shopProducts}
        maxLength={maxLength}
        optionsError={optionsError}
      />
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        style={{
          borderRadius: "50%",
          padding: "0px",
          height: "25px",
          width: "25px",
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          background: "#fff",
          border: "2px solid #005c45",
          color: "#005c45",
          cursor: "pointer",
        }}
      >
        <Image
          src={editSvg}
          style={{
            height: "20px",
            width: "20px",
          }}
          alt=""
        />
      </button>
      {modal}
    </>
  );
}
