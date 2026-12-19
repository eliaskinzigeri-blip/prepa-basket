// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { today } from "../lib/format";

const state: { profile: Record<string, unknown>; events: Record<string, unknown>[] } = { profile: {}, events: [] };
vi.mock("../state/app", () => ({ useApp: () => state }));
const { SessionLauncher } = await import("./SessionLauncher");

const base = { first_name: "N", session_minutes: 45, workout_locations: ["maison"], home_equipment: ["rameur"], has_hoop: true, injuries: [] };
function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; }
const mount = () => render(<MemoryRouter><SessionLauncher /><Routes><Route path="*" element={<Where />} /></Routes></MemoryRouter>);
afterEach(cleanup);

describe("lanceur de séance", () => {
  it("sans séance prévue : choisir un workout puis le lancer", () => {
    state.profile = base; state.events = [];
    mount();
    fireEvent.click(screen.getByText("Lancer une séance"));
    fireEvent.click(screen.getByText("Prise de muscle"));
    fireEvent.click(screen.getByText("Lancer la séance"));
    expect(screen.getByTestId("where").textContent).toBe("/seance/libre?template=muscle&lieu=maison");
  });
  it("séance déjà prévue aujourd'hui : le bouton propose de la commencer", () => {
    state.profile = base;
    state.events = [{ id: "e1", type: "workout", status: "planned", date: today(), start_min: 1035, end_min: 1095, title: "Jambes · sans les bras", location: "maison", payload: { template: "jambes" } }];
    mount();
    fireEvent.click(screen.getByText(/Une séance est déjà prévue aujourd’hui/));
    fireEvent.click(screen.getByText("La commencer maintenant"));
    expect(screen.getByTestId("where").textContent).toBe("/seance/e1");
  });
  it("bras blessé : seulement les jambes, ni tir ni dribble", () => {
    state.profile = { ...base, injuries: [{ zone: "bras", until: "2099-01-01" }] }; state.events = [];
    mount();
    fireEvent.click(screen.getByText("Lancer une séance"));
    expect((screen.getByText("Prise de muscle").closest("button") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText("Jambes · sans les bras").closest("button") as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByText("Session shoot").closest("button") as HTMLButtonElement).disabled).toBe(true);
  });
});
