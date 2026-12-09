import React from "react";
import { Button, Icon, Metric, PageHead, Panel } from "../../shared/ui";
import { money } from "../../shared/format";

import { ReservationTable } from "../reservations/ReservationTable";

export function Dashboard({ data, list, context, date, has, go, c, loading }) {
  const d = data.dashboard || {};
  const rs = list("rooms");
  const occupancy = d.rooms ? Math.round((d.occupied / d.rooms) * 100) : 0;
  return (
    <>
      <PageHead
        eyebrow="HOTEL OVERVIEW"
        title={`Good day, ${context.info.hotel}`}
        description={`Business date · ${date}`}
        action={
          has("reservations.view") && (
            <Button icon="calendar" onClick={() => go("/reservations")}>
              Reservations
            </Button>
          )
        }
      />
      <div className="metrics">
        {[
          ["Total rooms", d.rooms ?? "—", "bed", "Active room inventory"],
          [
            "Occupancy",
            `${occupancy}%`,
            "hotel",
            `${d.occupied || 0} rooms occupied`,
          ],
          [
            "Room-ready vacancies",
            d.clean ?? "—",
            "check",
            "Clean and unoccupied",
          ],
          [
            "Revenue today",
            money(d.revenue, c),
            "wallet",
            "Posted guest charges",
          ],
        ].map(([t, v, i, sub]) => (
          <Metric key={t} {...{ t, v, i, sub }} />
        ))}
      </div>
      <div className="dashboard-grid">
        <Panel
          title="Room availability"
          subtitle="Live room inventory by occupancy"
          action={
            has("rooms.view") && (
              <button className="text-btn" onClick={() => go("/rooms")}>
                View room board →
              </button>
            )
          }
        >
          <div className="occupancy">
            <div className="ring" style={{ "--pct": `${occupancy}%` }}>
              <div>
                <strong>{occupancy}%</strong>
                <small>Occupied</small>
              </div>
            </div>
            <div className="ring-legend">
              {[
                [
                  "Occupied",
                  rs.filter((r) => r.occupancy === "OCCUPIED").length,
                  "teal",
                ],
                [
                  "Reserved",
                  rs.filter((r) => r.occupancy === "RESERVED").length,
                  "amber",
                ],
                [
                  "Vacant",
                  rs.filter((r) => r.occupancy === "VACANT").length,
                  "gray",
                ],
              ].map(([t, v, cl]) => (
                <div key={t}>
                  <i className={cl} />
                  <span>{t}</span>
                  <b>{v}</b>
                </div>
              ))}
            </div>
          </div>
        </Panel>
        <Panel
          title="Today's activity"
          subtitle="Front office & cash collections"
        >
          <div className="activity">
            {[
              ["Expected arrivals", d.arrivals, "calendar"],
              ["Due departures", d.departures, "logout"],
              ["Collections", money(d.collections, c), "wallet"],
            ].map(([t, v, i]) => (
              <div key={t}>
                <span className="metric-icon">
                  <Icon name={i} />
                </span>
                <span>{t}</span>
                <b>{v ?? "—"}</b>
              </div>
            ))}
          </div>
        </Panel>
      </div>
      <Panel
        title="Reservation activity"
        subtitle="Most recent bookings"
        action={
          has("reservations.view") && (
            <button className="text-btn" onClick={() => go("/reservations")}>
              All reservations →
            </button>
          )
        }
      >
        <ReservationTable
          rows={list("reservations").slice(0, 6)}
          loading={loading}
        />
      </Panel>
    </>
  );
}
