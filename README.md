# StreetLens
### See the Road. Understand the Risk. Imagine Safer Streets.

**StreetLens** is an intelligent road-scene analysis platform designed to help understand traffic behaviour, identify potential road safety risks, and explore safer mobility scenarios through computer vision and interactive 3D visualization.

It aims to transform road-scene observations into meaningful insights that can support safer streets and data-driven urban mobility decisions.

## Overview

Road accidents and traffic conflicts often occur because of interactions between pedestrians, cyclists, and motor vehicles. Traditional road safety analysis can require significant manual observation and analysis.

StreetLens aims to simplify this process by bringing road-scene visualization, object analysis, traffic conflict exploration, and counterfactual scenario simulation into one platform.

## Key Features

- **Road Scene Analysis:** Analyse uploaded road-scene videos and explore traffic behaviour.
- **Object Detection:** Intended detection of pedestrians and vehicle categories such as cars, buses, and motorcycles.
- **Object Tracking:** Explore movement patterns and interactions between road users.
- **3D Scene Explorer:** Interactive 3D visualization for understanding road environments.
- **Traffic Conflict Analysis:** Explore potential conflict situations and risk indicators.
- **Scenario Explorer:** Examine different road conditions and traffic scenarios.
- **Counterfactual Replay:** Explore how alternative road-user behaviour could change a traffic situation.
- **Reports and Export:** Present analysis findings in a structured format.

*Note: Features requiring computer-vision models, calibrated measurements, or real-world traffic data should be considered experimental until their implementation and validation are complete.*

## Technology

The project uses a modern web-development approach.

- Frontend: React, TypeScript, Vite
- Visualization: Interactive 3D and data visualization
- Styling: Modern responsive interface
- Analysis: Computer vision integration (subject to model implementation)
- Development: Node.js and npm

## Getting Started

### Prerequisites

- Node.js
- npm

### Installation

```bash
git clone https://github.com/kayalvizhij-2008-it/StreetLens.git
cd StreetLens/streetlens-ui
npm install
```

### Run Locally

```bash
npm run dev
```

Open the local URL displayed in your terminal, usually:

```text
http://localhost:5173
```

### Production Build

```bash
npm run build
```

## Project Vision

StreetLens aims to move beyond conventional traffic dashboards by combining road-scene understanding, interactive visualization, and alternative-scenario exploration.

The long-term goal is to support researchers, urban planners, and road safety teams in understanding traffic conflicts and exploring safer road designs.

## Responsible Analysis

StreetLens is intended as a decision-support and research platform, not a replacement for certified road safety assessments. Physical traffic measurements and risk estimates require appropriate calibration, reliable input data, and validation.

## Repository

**GitHub:** https://github.com/kayalvizhij-2008-it/StreetLens

---

**StreetLens — See the Risk. Explore the Change. Build Safer Roads.**
