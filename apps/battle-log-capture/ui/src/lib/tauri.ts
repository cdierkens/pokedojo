import { invoke } from "@tauri-apps/api/core";

export interface CaptureStatusEvent {
  detail: null | string;
  message: string;
  state: string;
  ts: number;
}

export interface LogSummary {
  createdMs: number;
  fileName: string;
  sizeBytes: number;
}

export interface OverlayStateEvent {
  state: string;
}

export interface Settings {
  output_dir: string;
  player_name: string;
}

export type SubmitOutcome = { kind: "alreadySaved" } | { kind: "saved"; path: string };

export const CAPTURE_RUNNING_EVENT = "capture://running";
export const OVERLAY_STATE_EVENT = "overlay://state";

export const getSettings = () => invoke<Settings>("get_settings");
export const saveSettings = (s: Settings) => invoke<void>("save_settings", { s });
export const listLogs = () => invoke<LogSummary[]>("list_logs");
export const readLog = (fileName: string) => invoke<string>("read_log", { fileName });
export const getCaptureRunning = () => invoke<boolean>("get_capture_running");
export const setCaptureRunning = (running: boolean) => invoke<void>("set_capture_running", { running });
export const getCaptureState = () => invoke<string>("get_capture_state");
export const submitBattleLog = (text: string) => invoke<SubmitOutcome>("submit_battle_log", { text });
export const dismissShield = () => invoke<void>("dismiss_shield");
export const setDrawerOpen = (open: boolean) => invoke<void>("set_drawer_open", { open });
