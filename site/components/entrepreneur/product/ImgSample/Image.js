"use client"

import React, { useRef } from "react"
import { IoTrashOutline } from "react-icons/io5"
import "./style.css"

export default function Image({
  imgList = [],
  onUploadNew,
  onRemove,
  uploading = false,
  error = "",
  maxMedia = 6,
}) {
  const fileInputRef = useRef(null)
  const media = Array.isArray(imgList) ? imgList : []

  return (
    <>
      <div className="product-img-sample">
        <div className="input-cnt">
          <label htmlFor="">Media</label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*"
            style={{ display: "none" }}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ""
              if (file && typeof onUploadNew === "function") onUploadNew(file)
            }}
          />

          {media.length > 0 ? (
            <div className="product-media-list">
              {media.map((item) => {
                const url = String(item?.url ?? item ?? "")
                const type = String(item?.type ?? "").toLowerCase()
                const isVideo =
                  type.startsWith("video") ||
                  type === "video" ||
                  /\.(mp4|mov|webm)(\?|#|$)/i.test(url)
                return (
                  <div className="product-media-item" key={item?.id || url}>
                    {isVideo ? (
                      <video src={url} muted playsInline />
                    ) : (
                      <img src={url} alt="" />
                    )}
                    <button
                      type="button"
                      className="product-media-remove"
                      aria-label="Remove media"
                      title="Remove"
                      onClick={() => onRemove?.(item?.id || url)}
                      disabled={uploading}
                    >
                      <IoTrashOutline size={16} />
                    </button>
                  </div>
                )
              })}
              {media.length < maxMedia ? (
                <button
                  type="button"
                  className="product-media-add"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  {uploading ? "Uploading…" : "Upload new"}
                </button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="empty-media-cnt">
                <div
                  style={{
                    margin: "0",
                    height: "auto",
                    textAlign: "center",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <span
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <button
                      type="button"
                      style={{
                        color: "#fff",
                        background: "#000",
                        padding: "5px",
                        height: "auto",
                        fontSize: "x-small",
                        borderRadius: "5px",
                      }}
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                    >
                      <b>{uploading ? "Uploading…" : "Upload new"}</b>
                    </button>
                    &nbsp; &nbsp; &nbsp;
                    <small style={{ fontWeight: "500", color: "#727272" }}>
                      Select existing
                    </small>
                  </span>
                </div>

                <div style={{ margin: "0", height: "auto", textAlign: "center" }}>
                  <span>
                    <small style={{ fontWeight: "500", color: "#727272" }}>
                      Accepts video, and Images
                    </small>
                  </span>
                </div>
              </div>
            </>
          )}
          <div className="err-mssg">{error || ""}</div>
        </div>
      </div>
    </>
  )
}
