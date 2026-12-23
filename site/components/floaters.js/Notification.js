"use client";

/**
 * Notification Floater Component
 *
 * Displays user notifications and alerts.
 * Appears when clicking on the notification bell in the header.
 *
 * @module components/floaters/Notification
 */

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import "./style.css";
import filter_svg from "../../svgs/filter-svgrepo-com (1).svg";
import markasread_svg from "../../svgs/web-mark-as-favorite-star-svgrepo-com.svg";
import Image from "next/image";

function formatNotificationTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

function notificationType(row) {
  const source = String(row?.source_type ?? row?.type ?? "").trim();
  if (!source) return "Alert";
  return source.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function NotificationFloater() {
  const pathname = usePathname();
  const role = String(pathname ?? "").startsWith("/entrepreneur") ? "vendor" : "buyer";
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`/api/backend/notifications?role=${encodeURIComponent(role)}`, {
          credentials: "include",
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || "Could not load notifications.");
        if (cancelled) return;
        setNotifications(Array.isArray(json?.notifications) ? json.notifications : []);
      } catch (e) {
        if (!cancelled) {
          setNotifications([]);
          setError(e?.message || "Could not load notifications.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [role]);

  const markRead = async (notificationId) => {
    if (notificationId == null) return;
    try {
      const res = await fetch(`/api/backend/notifications/${encodeURIComponent(String(notificationId))}/read`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) return;
      setNotifications((prev) =>
        prev.map((row) => (String(row.id) === String(notificationId) ? { ...row, status: "read" } : row))
      );
    } catch {
      /* keep current list */
    }
  };

  const renderNotificationItem = (notification) => (
    <li key={notification.id}>
      <div style={{ justifyContent: "flex-start", alignItems: "center" }}>
        <span>
          <input
            type="checkbox"
            checked={String(notification.status ?? "").toLowerCase() === "read"}
            onChange={() => markRead(notification.id)}
            aria-label="Mark notification as read"
          />
        </span>
        &nbsp;&nbsp;
        <span>{notificationType(notification)}</span>
        &nbsp;&#8226;&nbsp;
        <span>{formatNotificationTime(notification.created_at)}</span>
      </div>

      <div style={{ justifyContent: "flex-start" }}>
        <span
          style={{
            borderRadius: "50%",
            border: "1px solid red",
            height: "18px",
            width: "18px",
            display: "flex",
            alignItems: "center",
            color: "red",
            justifyContent: "center",
            padding: "4px",
          }}
        >
          !
        </span>
        &nbsp;&nbsp;
        <span>{notification.title ?? "Notification"}</span>
      </div>

      <div>
        <p style={{ color: "#333333" }}>{notification.message ?? ""}</p>
      </div>
    </li>
  );

  return (
    <div className="notification-floater shadow-sm">
      <div
        className="shadow-sm"
        style={{
          borderBottom: "1px solid #efefef",
          borderBottomLeftRadius: "0",
          borderBottomRightRadius: "0",
        }}
      >
        <span>
          <small>
            <b>Alerts</b>
          </small>
        </span>

        <span>
          <span>
            <Image
              src={filter_svg}
              style={{ height: "18px", width: "20px" }}
              alt="Filter notifications"
            />
          </span>
          &nbsp;&nbsp;&nbsp;
          <span>
            <Image
              src={markasread_svg}
              style={{ height: "15px", width: "18px" }}
              alt="Mark as read"
            />
          </span>
        </span>
      </div>

      {loading ? <p style={{ padding: "12px" }}>Loading notifications...</p> : null}
      {!loading && error ? <p style={{ padding: "12px", color: "#b00020" }}>{error}</p> : null}
      {!loading && !error && notifications.length === 0 ? (
        <p style={{ padding: "12px" }}>No notifications yet.</p>
      ) : null}
      {!loading && !error && notifications.length > 0 ? (
        <ul>{notifications.map(renderNotificationItem)}</ul>
      ) : null}
    </div>
  );
}
