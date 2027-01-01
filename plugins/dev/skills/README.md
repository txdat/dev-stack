# Delivery flow

Diagram of the flow from a request to PRs, run by the user skill by skill or by [autopilot](autopilot/SKILL.md) in one line. [fix-bug](fix-bug/SKILL.md), [design-feature](design-feature/SKILL.md), [run-stack](run-stack/SKILL.md), and its lane files [plan-backed.md](run-stack/plan-backed.md) and [direct-edit.md](run-stack/direct-edit.md) own the rules of their steps.

[autopilot-design](autopilot-design/SKILL.md) runs autopilot's part of the flow up to each plan's auto-approval, then prints the units. `run-stack <unit> ... --auto-approve` delivers them, on the same harness or another.

```mermaid
flowchart TD
  IN([issue, requirement, or grill-me brief]) --> WHO{who drives?}
  WHO -- "the user, with a bug" --> UFB["fix-bug: Proposal, then the option the user confirms"]
  WHO -- "the user, otherwise" --> DG
  UFB --> DG
  WHO -- autopilot --> T1

  subgraph TRIAGE["autopilot only: triage and issue"]
    T1[read input, list items] --> T2{each item: bug or non-bug?}
    T2 -- bug --> FB["fix-bug: reproduce, Proposal"]
    T2 -- non-bug --> MER
    FB --> MER{merit}
    MER -- "no reason holds, or the user chose to proceed" --> ISS["create-issue, or the input issue"]
  end

  FB -- "no repro, unsupported mechanism, no root-cause fix, containment first" --> STOP1[[stop for the user]]
  MER -- "a reason holds, unsettled" --> STOP1
  MER -- "the user chose no change" --> NOCH([item ends with no change])

  ISS --> SPL["autopilot's main agent: split into units, route each"]
  SPL --> ABRF["for two or more units: run brief"]
  ABRF -- "plan-backed unit" --> PLN["one planner per unit: design-feature on it"] --> PL
  ABRF -- "direct-edit unit" --> ED
  SPL -- "design-system document, or a shared-environment write" --> STOP2
  PLN -- "wrong split" --> SPL
  PLN -- "direct edit after all: edit points" --> ED
  PLN -- "a question or route only the user settles, or a second wrong split" --> STOP2

  subgraph DESIGN["design-feature: one run when the user drives; autopilot joins at the files"]
    DG["changes and needs, then units"] --> SP["split each unit into PRs"] --> RT{route each unit}
    RT --> BR["the user answers the brief"] --> BRF["for two or more units: run brief"]
    BRF -- "plan-backed unit" --> PL["a stack of plans"]
    BRF -- "direct-edit unit" --> ED["one edit.md"]
  end

  RT -- "design-system document, or a shared-environment write" --> STOP2

  PL & ED --> RUN["run-stack: each unit in turn; autopilot adds --auto-approve"]
  RUN -- "pr1.spec.md" --> RF
  RUN -- "edit.md" --> WT

  subgraph PLAN["run-stack: plan-backed lane"]
    RF["review-feature: one reviewer per stack"] -- "needs-changes" --> RV["revise: one planner per stack"] --> RF
    RF -- ready --> AA["approved by the user, or auto-approved under autopilot"] --> EF[execute-feature]
    EF --> RC[review-code]
    RC -- "needs-changes" --> RP[code repairs] --> RC
    RC -- pass --> CP["create-pr: draft PRs, publish, remove worktrees"]
  end

  subgraph DIRECT["run-stack: direct-edit lane"]
    WT["worktree and branch from origin/Base"] --> EX["direct-edit chunk by Type"]
    EX --> MCK["main agent's checks: dev-check.js sequence and red"]
    MCK -- "check failure or missing proof: fix attempt" --> EX
    MCK --> PRV["any review the project's instructions require"]
    PRV --> RCH["review-change"]
    PRV & RCH -- "blocking findings" --> FIX["review-fixes chunk, then the checks again"]
    FIX -- "re-review by the review that found it" --> PRV & RCH
    RCH -- PASS --> PUB["push, draft PR, remove the worktree"]
  end

  RF & RC & RCH & PRV -- "round limit" --> STOP2[[stop this unit for the user]]
  EX & FIX & RP -- "failed-fix limit" --> STOP2

  CP & PUB & STOP2 --> NU{another unit?}
  NU -- yes --> RUN
  NU -- "no, and every unit of a run brief is delivered" --> CHK["check the outcomes; combined review for units that share a Base"] --> FIN
  NU -- "no, otherwise" --> FIN["report units, PRs, decisions, and what needs the user"]
  FIN -- "a unit or the outcome check stopped" --> HO["continue with the user's answers; autopilot writes a handoff first"]
  STOP1 --> HO

  classDef triage fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
  classDef design fill:#fce7f3,stroke:#db2777,color:#831843
  classDef plan fill:#ede9fe,stroke:#7c3aed,color:#4c1d95
  classDef direct fill:#dcfce7,stroke:#16a34a,color:#14532d
  classDef review fill:#fef3c7,stroke:#d97706,color:#78350f
  classDef stop fill:#fee2e2,stroke:#dc2626,color:#7f1d1d
  classDef done fill:#ccfbf1,stroke:#0d9488,color:#134e4a
  classDef io fill:#f1f5f9,stroke:#475569,color:#0f172a
  class IN,NOCH,WHO io
  class T1,T2,FB,MER,ISS,UFB triage
  class DG,SP,RT,BR,BRF,ABRF,PL,ED,SPL,PLN design
  class RV,AA,EF,RP plan
  class WT,EX,MCK,FIX,PUB direct
  class RF,RC,PRV,RCH,CHK review
  class STOP1,STOP2,HO stop
  class CP,FIN done
  style TRIAGE fill:#eff6ff,stroke:#2563eb
  style DESIGN fill:#fdf2f8,stroke:#db2777
  style PLAN fill:#f5f3ff,stroke:#7c3aed
  style DIRECT fill:#f0fdf4,stroke:#16a34a
```

Colors: blue triage, pink design, purple plan-backed, green direct edit, amber review, red stop, teal done.
