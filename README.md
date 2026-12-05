<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="app/render/public/brand/TissueLab_banner_dark.png">
    <img src="app/render/public/brand/TissueLab_banner_light.png" width="100%" alt="TissueLab: a co-evolving agentic AI system for medical image analysis">
  </picture>
</div>

<br>

<div align="center">

[![arXiv](https://img.shields.io/badge/arXiv-2509.20279-b31b1b.svg)](https://arxiv.org/abs/2509.20279)
[![License](https://img.shields.io/badge/License-Penn%20Academic-blue.svg)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.11+-blue.svg)](https://python.org)
[![Node](https://img.shields.io/badge/Node-24+-339933.svg)](https://nodejs.org)

**[Paper](https://arxiv.org/abs/2509.20279)** · **[Demo video](https://www.youtube.com/watch?v=rssWT4Mehqw)** · **[Experiments](https://github.com/zhihuanglab/TissueLab-Experiment)** · **[Website](https://www.tissuelab.org)**

</div>

> Ask a research question about a slide or a scan. TissueLab plans the analysis, runs the models, shows every intermediate result, and learns from your corrections.

**This edition** runs the analysis on your own machine with one local Python service; slides and results stay on local disk. Sign-in, your profile and the Community page use the hosted TissueLab cloud.

## How it works

```mermaid
flowchart LR
    Q["Ask a research<br/>question"] --> P["Agent plans<br/>the workflow"]
    P --> T["Task nodes run<br/>segmentation, classification"]
    T --> V["Intermediate results<br/>on the slide"]
    V --> A["Quantitative<br/>answer"]
    V --> X["Expert reviews<br/>and corrects"]
    X -.->|"model-level"| T
    X -.->|"strategy- and slide-level"| P

    classDef ask fill:#e8edf3,stroke:#64748b,color:#18283a
    classDef run fill:#d2eee9,stroke:#238477,color:#123b36
    classDef learn fill:#e1ebff,stroke:#526fbc,color:#1e3660
    class Q,A ask
    class P,T,V run
    class X learn
```

*Corrections feed back at three levels. None of them retrains the underlying foundation models; see [Co-evolution](#8-reproducing-the-co-evolution-experiments).*

## Contents

- [Overview](#1-overview)
- [Quick start](#2-quick-start)
- [Configuration](#3-configuration)
- [Docker and the Research panel](#4-docker-and-the-research-panel)
- [Architecture](#5-architecture)
- [Task nodes](#6-task-nodes)
- [Integrate your own model](#7-integrate-your-own-model)
- [Reproducing the co-evolution experiments](#8-reproducing-the-co-evolution-experiments)
- [Building installers](#9-building-installers)
- [News](#news) · [Contributing](#contributing) · [License](#license) · [Citation](#citation)

## 1. Overview

**Results in the paper**

| Task | Result |
| --- | --- |
| Neoplastic cell quantification, colon cancer | **94.9%** accuracy after 10–30 minutes of feedback, ahead of VLM baselines |
| Lymph node metastasis classification | Correlation **0.827 → 0.933** from distilled corrective skills, models unchanged |
| Tubule formation scoring | **Macro-AUC 0.836** after 20 rounds of workflow co-evolution, matching training-based adaptation |

**Features**

| Feature | What it does |
| --- | --- |
| Question answering | Ask in plain language about whole-slide images and radiology volumes |
| Agentic workflows | The agent plans, runs and explains multi-step analyses |
| Interactive analysis | Every intermediate result is shown on the image and can be corrected |
| Cross-domain tools | Pathology, radiology and spatial omics task nodes |
| Active learning | Pixel-level corrections retrain classifiers within the session |
| Open source | A sustainable ecosystem for computational research and clinical adoption |

<details>
<summary><b>Abstract</b></summary>

Agentic AI is rapidly advancing in healthcare and biomedical research. End-to-end vision-language models (VLM) like GPT-5, trained on image-text alignment, are limited in multi-step quantitative reasoning, and current agentic systems built on fixed toolboxes or VLM dialogues lack mechanisms to refine their analytical reasoning under expert feedback.

Here we present "TissueLab", a co-evolving agentic AI system that allows humans to ask direct research questions, automatically orchestrates workflow and invokes tools as needed, and conducts analyses where experts can visualize intermediate results and refine them. With transparent multi-level adaptation, it delivers accurate results in unseen disease contexts within minutes without massive datasets or retraining.

In colon cancer, TissueLab reached 94.9% accuracy in neoplastic cell quantification within 10-30 minutes of feedback, outperforming VLM baselines. In lymph node metastasis classification, it distilled corrective skills from errors, raising correlation from 0.827 to 0.933 without modifying the underlying models. On tubule formation scoring, it co-evolved its workflow over 20 rounds to macro-AUC 0.836, surpassing human-designed workflows and matching training-based adaptation. Frozen workflows retained these gains on external cohorts across institutions and platforms.

Released as a publicly available ecosystem, TissueLab can accelerate computational research and translational adoption in medical imaging and provide a foundation for transparent and reproducible medical AI.

</details>

**Demo videos:** [tool-level co-evolution](tutorials/Tool-level%20co-evolving%20demo_v2.mp4) · [TL Coscientist in the app](tutorials/TissueLab_Research_Demo_v2.mp4)

## 2. Quick start

### 2.1 Prerequisites

| Requirement | Version | Needed for |
| --- | --- | --- |
| Node.js | 24+ ([download](https://nodejs.org/en/download/)) | Electron shell and renderer |
| Python | 3.11, with conda or any virtualenv | The TissueLab service |
| libvips | Full build (see below) | `.svs`, `.ndpi`, `.mrxs` and JPEG-2000 TIFF slides |
| NVIDIA GPU | Recommended | Task nodes (the service itself runs on CPU) |
| Docker | Engine or Desktop | Research panel ([section 4](#4-docker-and-the-research-panel)) |

libvips: `brew install vips` on macOS; on Windows step 2.2 downloads it (`python scripts/fetch_libvips.py`).

### 2.2 Install

```bash
git clone https://github.com/zhihuanglab/TissueLab.git
cd TissueLab/app

# Electron shell + renderer
npm install
cd render && npm install
cp .env.example .env.local                # sign-in settings
cd ..

# Python service
cd service
conda create -n tissuelab python=3.11
conda activate tissuelab
pip install -r requirements-macos.txt     # or requirements-windows.txt / requirements-linux.txt
python scripts/fetch_libvips.py           # Windows only: the full libvips build (.svs, .ndpi, .mrxs)
cp .env.example .env.local                # optional: add OPENAI_API_KEY for the agent
```

### 2.3 Run

Start the service and the app in two terminals.

```bash
# Terminal 1: Python service on http://127.0.0.1:5001
cd app/service
python main.py
```

```bash
# Terminal 2: Electron + Next.js dev server with hot reload
cd app
npm run dev
```

| Want to… | Do this |
| --- | --- |
| Run a production-style desktop build | `npm run build && npm start` in `app/` |
| Use the renderer in a browser | `cd app/render && npm run dev`, then open http://localhost:3000 |
| Change port, bind address or data folder | `python main.py --port N --host H --service-root DIR` |

> [!WARNING]
> The service performs no authentication and listens on `127.0.0.1` by default. Pass `--host 0.0.0.0` only on a network you trust. See [docs/local-mode.md](docs/local-mode.md).

## 3. Configuration

Everything works with the defaults. Changes go in `.env.local` files, which are gitignored.

The LLM connection, including a separate one for the Research panel, can also be set in the app under **Preferences → AI Models**. It is saved to `<service root>/storage/llm_settings.json` and takes precedence over `.env.local`.

### 3.1 Service

Set in `app/service/.env.local`.

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Enables the LLM agent. Everything else works without it. Any non-empty value works for servers that do not check keys. |
| `OPENAI_BASE_URL` | Any OpenAI-compatible server (vLLM, Ollama, LM Studio, …), e.g. `http://localhost:11434/v1` |
| `LLM_MODEL` | Model used by every role unless overridden. Default `gpt-5.2` on OpenAI. |
| `LLM_API` | `chat` (default for custom base URLs) or `responses` (default on api.openai.com) |
| `TL_SERVICE_ROOT` | Where `storage/` lives (slides, registry, logs); the desktop app uses its per-user data folder |
| `TL_HOST` | Bind address, default `127.0.0.1` |
| `TL_RENDERER_PORTS` | Ports the renderer may call the service from in a browser, default `3000-3099` (the desktop app passes the one it uses). Pages from any other origin are refused; see [docs/local-mode.md](docs/local-mode.md#network-exposure) |
| `TL_ALLOWED_ORIGINS` | Extra browser origins allowed to call the service, e.g. `http://lab-host:3000` when the renderer is opened from another machine |
| `PUBLIC_DATA_PATH` | Extra read-only data folder shown as `samples/Data` |
| `TL_BUNDLE_BASE_URL` | HTTPS host for task node bundles (catalog + archives) |
| `CODEEXEC_DOCKER` | Whether chat code execution uses Docker; default `auto` |

Per-role model overrides: `WORKFLOW_MODEL`, `CHAT_MODEL`, `CODE_MODEL`, `RANKING_MODEL`, `OPENAI_MODEL_ROUTER`, `OPENAI_VISION_MODEL`.

### 3.2 Renderer

Set in `app/render/.env.local` (copied from `.env.example` during install).

| Variable | Purpose |
| --- | --- |
| `PUBLIC_AI_SERVICE_API_ENDPOINT` · `PUBLIC_AI_SERVICE_SOCKET_ENDPOINT` | Pin the service the app talks to. Unset by default: the app uses the port the desktop shell started the service on (5001, or the next free port when 5001 is taken), and `127.0.0.1:5001` in a plain browser. Setting them turns that fallback off |
| `PUBLIC_COMMUNITY_API_ENDPOINT` | Hosted Community API, `https://ctrl.vlm.ai/api` |
| `NEXT_PUBLIC_FIREBASE_*` · `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Public identifiers of the hosted TissueLab Firebase project (sign-in, profile) |

## 4. Docker and the Research panel

Only the **Research** panel needs Docker.

| Platform | Install |
| --- | --- |
| Windows | `winget install --id Docker.DockerDesktop --exact --source winget`, then open Docker Desktop. If WSL is missing, run `wsl --install` in an administrator PowerShell and restart. |
| macOS | `brew install --cask docker-desktop && open -a Docker`, or the [Docker Desktop installer](https://docs.docker.com/desktop/setup/install/mac-install/) |
| Linux | [Docker Engine installation guide](https://docs.docker.com/engine/install/) |

Check that `docker version` shows both **Client** and **Server** (if `docker` is not recognized, open a new terminal; if **Server** is missing, start Docker and wait), then:

1. Set an LLM connection in **Preferences → AI Models**.
2. Open a workspace with slides and a patient/cohort CSV.
3. Click **Start Research**. The first run sets up its environment and takes a few minutes.

Instructions come from `program.md`; with several cohort CSVs, set `cohort_file` in its YAML header. If Docker was installed while TissueLab was open, restart TissueLab.

## 5. Architecture

```mermaid
flowchart TD
    E["<b>Electron shell</b><br/>app/electron"]
    R["<b>Next.js renderer</b><br/>app/render"]
    S["<b>TissueLab service</b><br/>app/service · 127.0.0.1:5001"]
    N["<b>Task nodes</b><br/>own conda environments"]
    D[("Local disk<br/>Zarr sidecars + JSON stores")]
    L["LLM endpoint<br/>OpenAI or compatible"]
    C["TissueLab cloud<br/>Firebase Auth · Firestore · Community API"]

    E -->|"IPC / preload bridge"| R
    R -->|"REST + WebSocket"| S
    S -->|"init · read · execute"| N
    S --> D
    S -.->|"optional"| L
    R -.->|"sign-in, profile, Community"| C

    classDef ui fill:#e8edf3,stroke:#64748b,color:#18283a
    classDef core fill:#d2eee9,stroke:#238477,color:#123b36
    classDef ext fill:#e1ebff,stroke:#526fbc,color:#1e3660
    class E,R ui
    class S,D core
    class N,L,C ext
```

| Layer | Highlights |
| --- | --- |
| **Desktop** (Electron) | Cross-platform desktop app · secure native access to medical image files · downloads, installs and starts task node environments |
| **Frontend** (Next.js + React) | Modern React UI · real-time image visualization · interactive annotation tools · responsive design for medical workflows |
| **Backend** (Python + FastAPI) | Medical image processing and tile rendering · workflow runtime driving task nodes · REST + WebSocket for live updates · LLM agent for planning, chat and code generation · active learning for continuous classifier improvement |

Workflow history, feedback preferences and the agent's learned corrections are JSON files under `<service root>/storage/`.

### 5.1 Repository structure

```text
TissueLab/
├── app/
│   ├── electron/          Windows/macOS/Linux desktop shell; starts the bundled service
│   ├── render/            Next.js renderer (React 19, OpenSeadragon, NiiVue)
│   └── service/           Python service (FastAPI)
│       ├── main.py
│       ├── app/api/       HTTP routes (below)
│       ├── app/services/  slide I/O, segmentation, classifiers, workflows, code sandbox
│       │   └── agent/     LLM agent, Research panel, paper CLIs
│       └── scripts/       libvips fetcher, Zarr maintenance
├── docs/                  local-mode.md
└── tutorials/             demo videos
```

### 5.2 API

| Route | Purpose |
| --- | --- |
| `/api/tasks` | Workflow orchestration, node registration, classifier I/O |
| `/api/seg` | Segmentation requests and results |
| `/api/load` · `/api/thumbnail` | Image, tile and thumbnail loading |
| `/api/data` | Dataset and file metadata |
| `/api/radiology` | Volumetric (NiiVue) workflows |
| `/api/review` | Review and annotation |
| `/api/activation` | Task node activation status (SSE) |
| `/api/feedback` · `/api/workflow_history` | Feedback preferences, workflow history |
| `/api/agent` | LLM agent and Research sessions |
| `/api/fm` · `/api/users` | File manager, local profile |
| `/ws` | WebSocket: segmentation, thumbnails, presence |

## 6. Task nodes

Model inference runs in **task nodes**: separate conda environments that the service starts and calls over HTTP. Nodes are managed on the **Community** page; pre-built bundles (Windows, macOS) install from there.

### 6.1 Activate a Model Zoo node

Nodes without a bundle (e.g. TotalSegmentator, Ark+, CheXzero) are listed but inactive.

1. Clone the [Model Zoo](https://github.com/zhihuanglab/Tissuelab-Model-Zoo) on the machine that runs the service.
2. Create a conda environment from the node's `requirements.txt`.
3. Click **Activate** on the node, then choose its `*_tasknode.py` and that environment.

The activation is remembered across launches. Each node's README describes its weights, inputs and outputs.

## 7. Integrate your own model

TissueLab supports seamless integration of custom AI models into the co-evolving agentic system: train your own models, collect data, and contribute to the ecosystem. Wrap your model as a task node and it becomes a tool the agent can plan with, alongside the built-in ones.

```mermaid
flowchart LR
    M["Your model"] --> N["Task node service<br/>init · read · execute"]
    N --> R["Register in TissueLab<br/>Upload New Model"]
    R --> W["Agent workflows<br/>+ active learning"]
    W --> C["Share the classifier<br/>on Community"]

    classDef step fill:#d2eee9,stroke:#238477,color:#123b36
    class M,N,R,W,C step
```

### 7.1 Write the node

A task node is an HTTP service with these endpoints:

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/init` | POST | Load the model with a configuration |
| `/read` | GET | Describe the inputs it expects |
| `/execute` | POST | Run the model and return results |
| `/progress` | GET | Optional: progress as Server-Sent Events |
| `/cancel` | POST | Optional: stop a running job |

```python
from typing import Any, Dict
from fastapi import FastAPI

app = FastAPI()

@app.post("/init")
async def init_model(config: Dict[str, Any]): ...      # load weights

@app.get("/read")
async def input_requirements(): ...                    # input schema

@app.post("/execute")
async def execute(input_data: Dict[str, Any]): ...     # run inference, write results
```

Start from a [Model Zoo](https://github.com/zhihuanglab/Tissuelab-Model-Zoo) node: it already reads and writes TissueLab's Zarr layout. The [TissueLab SDK](https://github.com/zhihuanglab/TissueLab-SDK) (`pip install tissuelab-sdk`) has ready-made image loading, pre- and post-processing.

### 7.2 Register it

Open **Community → Factories → Upload New Model**, give the node a name and its script path, and optionally a `requirements.txt`. A conda environment is created if you do not pick one.

### 7.3 Walking toward clinical intelligence

- **Label data** with TissueLab's annotation tools.
- **Collect data efficiently** with active learning.
- **Keep the classifier**: it is saved as a `.tlcls` file.
- **Contribute to the ecosystem**: upload it to the **Community** page (TissueLab account required) so everyone can build on it and improve it further.

## 8. Reproducing the co-evolution experiments

Improving a single analysis happens in the app. The paper's two cohort-scale experiments, which iterate over a training set against ground truth, ship as command-line modules so they can be re-run exactly.

### 8.1 In the app

| Level | What you do | Where |
| --- | --- | --- |
| **Model-level** (Fig. 5, Supp. Fig. 5) | Correct wrong patches or cells and retrain. Only a light head on the frozen model changes, so the fix shows on the same slide; the classifier is reused on later slides. | Image viewer → Review / Workflow graph |
| **Strategy-level** (model selection) | Ask in chat and judge the result; the agent's model choice and corrections follow your feedback. | Image viewer → Agent |
| **Slide-level** (SEA-AD biomarker discovery) | Click **Start Research** on a workspace with slides and a cohort CSV; each round proposes, runs and judges candidate measurements. | Research panel |

### 8.2 From the command line

| Experiment | Module | LLM |
| --- | --- | --- |
| **Strategy-level**: corrective skills + VLM reflector, lymph node metastasis (Section 2.6) | [`reflector_agent/`](app/service/app/services/agent/reflector_agent/README.md): `bootstrap` · `learn` · `filter-all` · `evaluate` | Service's OpenAI-compatible connection, default `gpt-5.4` |
| **Slide-level**: workflow co-evolution against ground truth, tubule formation (Section 2.7) | [`discovery_agent/`](app/service/app/services/agent/discovery_agent/README.md) | `claude-opus-4-6` via the `anthropic` SDK (`ANTHROPIC_API_KEY`), as in the paper |

Both read keys from `app/service/.env.local` and take an experiment folder (`GT.csv`, `problem.md`, one folder of app outputs per slide); each module's README has the details. Producing those per-slide outputs is the expensive step, so [TissueLab-Experiment](https://github.com/zhihuanglab/TissueLab-Experiment) links ready-made bundles (Google Drive) for the lymph node (LNCO2) and tubule (TCGA-BRCA) cohorts: patch embeddings and classifications, nuclei segmentation and region masks, plus the published runs' task files and results.

**Strategy-level: score the published skills.** `reflector_agent/skills/lymph_node_metastasis/` ships the learned knowledge base (Skills 1 and 2, the analysis code, the reflector prompt), so the paper's final configuration scores without any LLM call.

```bash
cd app/service

# Step 0: one case folder per slide from the app's patch classification
# (slide + zarr store -> contours JSON, overview, crops); then add GT.csv and problem.md
python -m app.services.patch_regions \
  --zarr /data/LNCO2/<slide>.ndpi.zarr --slide /data/LNCO2/<slide>.ndpi \
  --name <slide> --out-dir /data/ln/cases/<slide> \
  --classes "lymphnode_contours=Lymph node,tumor_contours=Tumor" --crop lymphnode_contours

# Score the shipped skills, run the reflector over the cohort, score again
S=app/services/agent/reflector_agent/skills/lymph_node_metastasis
python -m app.services.agent.reflector_agent evaluate \
  --training-dir /data/ln --analysis $S/analysis_with_skills_2.py
python -m app.services.agent.reflector_agent filter-all \
  --training-dir /data/ln --out /data/ln_filtered --prompt $S/reflector_prompt.json
python -m app.services.agent.reflector_agent evaluate \
  --training-dir /data/ln_filtered --analysis $S/analysis_with_skills_2.py
```

**Strategy-level: learn the skills from scratch.** Each round proposes one rule from the misclassified slides and keeps it only if it fixes at least one and breaks none; results go to `<training-dir>/<name>/knowledge_base/`. `bootstrap` writes the skill-free base script from `problem.md`.

```bash
# same shell as above ($S = the shipped skills folder)
python -m app.services.agent.reflector_agent learn \
  --training-dir /data/ln --analysis $S/analysis_base.py --name relearn --rounds 5
python -m app.services.agent.reflector_agent evaluate \
  --training-dir /data/ln --analysis /data/ln/relearn/analysis_current.py
```

**Slide-level: 20 rounds of workflow refinement.** Task files come from TissueLab-Experiment, `Tubule Score/agent/`.

```bash
pip install anthropic
cp "<TissueLab-Experiment>/Tubule Score/agent/"{problem.md,human_insights.md} /data/tubule/train/
python -m app.services.agent.discovery_agent \
  --training-dir /data/tubule/train --name my_run --auto 20
# round N workflow: my_run/rounds/roundN.py · trajectory: my_run/experiment_log.txt
```

## 9. Building installers

The desktop app bundles a frozen copy of the service. Freeze it from a **clean** environment: torch and the rest of the deep-learning stack belong in task node environments, not in the installer.

```bash
# 1. Freeze the service → app/service/dist/TissueLab_AI/
conda create -n tissuelab-pack python=3.11 && conda activate tissuelab-pack
cd app/service
pip install -r requirements-packaging.txt pyinstaller
python scripts/fetch_libvips.py                   # Windows only; on macOS `brew install vips`
pyinstaller --noconfirm --clean main_windows.spec # or main_macos.spec
```

```bash
# 2. Build the desktop app, from the repository root (step 1 ends in app/service).
#    Remove the previous copy first: cp into an existing folder nests the new
#    build inside it and the old one gets packaged.
cd ../..
rm -rf app/electron/assets/TissueLab_AI
cp -R app/service/dist/TissueLab_AI app/electron/assets/TissueLab_AI
# PowerShell: Remove-Item -Recurse -Force app\electron\assets\TissueLab_AI -ErrorAction Ignore
#             Copy-Item -Recurse app\service\dist\TissueLab_AI app\electron\assets\TissueLab_AI
cd app
# The renderer needs app/render/.env.local (step 2.2 copies it from .env.example).
# Its values are compiled into the installer here; adding one after install has no effect.
npm run build      # renderer → render/.next/standalone
npm run dist:win   # dist/TissueLab-Setup-<version>.exe + dist/win-unpacked/
npm run dist:mac   # DMG
```

An installed app reads the service's `.env.local` from `%APPDATA%\TissueLab\` (Windows) or `~/Library/Application Support/TissueLab/` (macOS), in addition to **Preferences → AI Models**.

---

## News

- **Sep 29, 2025** · Initial release of the TissueLab open-source ecosystem.
- **Sep 24, 2025** · Paper published on [arXiv:2509.20279](https://arxiv.org/abs/2509.20279).

## Contributing

Contributions are welcome. Please open a [GitHub Issue](https://github.com/zhihuanglab/TissueLab/issues) to report a bug or discuss a change before sending a pull request.

## License

Penn Academic Software License; see [LICENSE](LICENSE). Commercial use requires a separate license from the University of Pennsylvania.

## Acknowledgments

We gratefully acknowledge support from our institutions and all contributors. This work represents a collaborative effort to advance medical imaging AI through open-source innovation.

- **Institutional support:** Department of Pathology and Department of Electrical and Systems Engineering, University of Pennsylvania
- **Community:** all open-source contributors and the broader medical AI community
- **Related work:** TissueLab builds on and integrates with many open-source medical imaging tools and frameworks; we thank the developers and researchers behind them.

## Citation

If you use TissueLab in your research, please cite our paper:

```bibtex
@article{li2025co,
  title={A co-evolving agentic AI system for medical imaging analysis},
  author={Li, Songhao and Xu, Jonathan and Bao, Tiancheng and Liu, Yuxuan and Liu, Yuchen and Liu, Yihang and Wang, Lilin and Lei, Wenhui and Wang, Sheng and Xu, Yinuo and Cui, Yan and Yao, Jialu and Koga, Shunsuke and Huang, Zhi},
  journal={arXiv preprint arXiv:2509.20279},
  year={2025}
}
```
