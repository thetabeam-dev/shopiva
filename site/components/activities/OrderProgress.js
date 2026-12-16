"use client";

/**
 * Order Progress Component
 *
 * The app's progress card for orders and returns: icon tiles joined by a line, four to a
 * row, snaking back along a second row (`deedyte/src/pages/OrderDetail.js`, `ReturnDetail.js`).
 *
 * @module components/activities/OrderProgress
 */

import {
  IoBagCheck,
  IoBagCheckOutline,
  IoBoat,
  IoBoatOutline,
  IoCar,
  IoCarOutline,
  IoCheckmarkDone,
  IoCheckmarkDoneOutline,
  IoCube,
  IoCubeOutline,
  IoShieldCheckmark,
  IoShieldCheckmarkOutline,
  IoStorefront,
  IoStorefrontOutline,
  IoTime,
  IoTimeOutline,
  IoWallet,
  IoWalletOutline,
} from "react-icons/io5";

// ============================================================================
// CONSTANTS
// ============================================================================

/** Steps per row, as in the app */
const STEPS_PER_ROW = 4;

/** [outline, filled] icon per step key */
const STEP_ICONS = {
  time: [IoTimeOutline, IoTime],
  checkmarkDone: [IoCheckmarkDoneOutline, IoCheckmarkDone],
  cube: [IoCubeOutline, IoCube],
  boat: [IoBoatOutline, IoBoat],
  car: [IoCarOutline, IoCar],
  bagCheck: [IoBagCheckOutline, IoBagCheck],
  shieldCheckmark: [IoShieldCheckmarkOutline, IoShieldCheckmark],
  wallet: [IoWalletOutline, IoWallet],
  storefront: [IoStorefrontOutline, IoStorefront],
};

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * @param {object} props
 * @param {string} props.title - e.g. "Order progress"
 * @param {string} props.subtitle - e.g. "Track where your order is right now"
 * @param {{ steps: object[], current: number, stopped: boolean }} props.progress - From `describeOrderProgress` / `describeReturnProgress`
 * @param {string} [props.stoppedNote] - Shown when the record left the usual flow
 * @returns {JSX.Element}
 */
export default function OrderProgress({ title, subtitle, progress, stoppedNote = "" }) {
  const { steps, current, stopped } = progress;
  const reached = (index) => !stopped && current >= index;

  const topCount = Math.min(STEPS_PER_ROW, steps.length);
  const topRow = steps.slice(0, topCount).map((step, index) => ({ step, index }));
  const bottomRow = steps
    .slice(topCount)
    .map((step, offset) => ({ step, index: offset + topCount }))
    .reverse();

  const renderStep = ({ step, index }, { lineToLeft = false, drop = false } = {}) => {
    const done = !stopped && current >= 0 && index < current;
    const active = !stopped && index === current;
    const showSideLine = index + 1 < steps.length && (lineToLeft || index < topCount - 1);
    const [Outline, Filled] = STEP_ICONS[step.icon];
    const Icon = active ? Filled : Outline;
    const on = done || active;

    return (
      <div key={step.label} className="act-od-step">
        {showSideLine ? (
          <span
            className={[
              "act-od-line",
              lineToLeft ? "act-od-line--left" : "",
              reached(index + 1) ? "is-on" : "",
            ].join(" ")}
          />
        ) : null}
        {drop ? <span className={`act-od-drop ${reached(topCount) ? "is-on" : ""}`} /> : null}
        <span className={`act-od-icon ${done ? "is-done" : ""} ${active ? "is-active" : ""}`}>
          <Icon size={22} color={on ? "#ffffff" : "#9ca3af"} />
        </span>
        <span className={`act-od-step__label ${on ? "is-on" : ""}`}>{step.label}</span>
      </div>
    );
  };

  return (
    <div className="act-od-progress">
      <p className="act-od-label">{title}</p>
      <p className="act-od-sub">{subtitle}</p>
      <div className="act-od-card act-od-card--progress">
        <div className="act-od-row act-od-row--gap">
          {topRow.map((item) =>
            renderStep(item, { drop: item.index === topCount - 1 && bottomRow.length > 0 })
          )}
        </div>
        <div className="act-od-row">
          {bottomRow.length < topRow.length ? <div className="act-od-step act-od-step--spacer" /> : null}
          {bottomRow.map((item) => renderStep(item, { lineToLeft: item.index < steps.length - 1 }))}
        </div>
      </div>
      {stopped ? <p className="act-od-stopped">{stoppedNote}</p> : null}
    </div>
  );
}
