import { invoke } from "@tauri-apps/api/core";

interface Settings {
  player_name: string;
  output_dir: string;
  reference_width: number;
}

const form = document.getElementById("settings-form") as HTMLFormElement;
const playerName = document.getElementById("player-name") as HTMLInputElement;
const outputDir = document.getElementById("output-dir") as HTMLInputElement;
const referenceWidth = document.getElementById("reference-width") as HTMLInputElement;
const captureButton = document.getElementById("capture-reference") as HTMLButtonElement;
const status = document.getElementById("status") as HTMLParagraphElement;

function setStatus(message: string): void {
  status.textContent = message;
}

async function loadSettings(): Promise<void> {
  try {
    const s = await invoke<Settings>("get_settings");
    playerName.value = s.player_name;
    outputDir.value = s.output_dir;
    referenceWidth.value = String(s.reference_width);
  } catch (err) {
    setStatus(`Failed to load settings: ${err}`);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const settings: Settings = {
    player_name: playerName.value,
    output_dir: outputDir.value,
    reference_width: Number(referenceWidth.value) || 1920,
  };
  try {
    await invoke("save_settings", { s: settings });
    setStatus("Settings saved.");
  } catch (err) {
    setStatus(`Failed to save settings: ${err}`);
  }
});

captureButton.addEventListener("click", async () => {
  try {
    const path = await invoke<string>("capture_reference");
    setStatus(`Saved reference frame to ${path}. Crop it to the Export button.`);
  } catch (err) {
    setStatus(`Failed to capture reference: ${err}`);
  }
});

void loadSettings();