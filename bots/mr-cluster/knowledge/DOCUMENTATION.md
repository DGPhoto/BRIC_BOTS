# sspawn Documentation

**SLURM Pipeline Respawn & Monitor** - A resilience wrapper for HPC pipeline workflows

Version: 1.0.0  
Author: David Galligani <david.galligani@bric.ku.dk>  
Biotech Research & Innovation Centre (BRIC), University of Copenhagen

---

## Table of Contents

1. [Overview](#overview)
2. [Installation](#installation)
3. [Quick Start](#quick-start)
4. [Modes](#modes)
   - [Generic Mode](#generic-mode)
   - [Chain Mode](#chain-mode)
   - [Nextflow Mode](#nextflow-mode)
   - [Snakemake Mode](#snakemake-mode)
   - [Bio-pype Mode](#bio-pype-mode)
5. [CLI Reference](#cli-reference)
6. [Session Management](#session-management)
7. [Job State Handling](#job-state-handling)
8. [Orphan Handling](#orphan-handling)
9. [Architecture](#architecture)
10. [Troubleshooting](#troubleshooting)
11. [Examples](#examples)

---

## Overview

`sspawn` is a resilience wrapper for SLURM pipeline workflows. It monitors job trees and automatically respawns preempted or timed-out jobs, keeping pipeline dependency chains alive.

### Key Features

- **Automatic respawn**: Recovers from TIMEOUT and PREEMPTED states
- **Multiple workflow engines**: Native support for Nextflow, Snakemake, bio-pype
- **Dependency tracking**: Maintains job DAG integrity across respawns
- **Orphan handling**: Detects and manages jobs orphaned by parent respawns
- **Session persistence**: Survives terminal disconnection with `--daemon` mode
- **Live monitoring**: Real-time status with `--watch`

### Design Principles

1. **sspawn is a supervisor, not an orchestrator** - It monitors and recovers, but doesn't manage workflow logic
2. **Conservative by default** - Never cancels running jobs unless explicitly requested
3. **Workflow engine is the source of truth** - sspawn defers to Nextflow/Snakemake/bio-pype for pipeline state

---

## Installation

### Prerequisites

- SLURM cluster with `sbatch`, `squeue`, `sacct`, `scancel` commands
- Rust toolchain (minimum 1.75.x)
- Shared filesystem (NFS home directory)

### Build from Source

```bash
# Extract package
tar xzf sspawn-rs.tar.gz
cd sspawn-rs/

# Build release binary
make clean
make release

# Binary available at:
# target/release/sspawn

# Optional: copy to PATH
cp target/release/sspawn ~/.local/bin/
```

### Verify Installation

```bash
sspawn --help
sspawn --version
```

---

## Quick Start

### Basic Usage

```bash
# Monitor a pipeline script (auto-detects mode)
sspawn my_pipeline.sh

# Force a specific mode
sspawn --nextflow run_nf.sh
sspawn --snakemake run_snake.sh
sspawn --biopype run_pype.sh

# Run in background (survives terminal close)
sspawn --daemon my_pipeline.sh

# Monitor an active session
sspawn --watch 20260330_120000

# List all sessions
sspawn --list
```

### Typical Workflow

1. **Launch**: `sspawn --daemon my_pipeline.sh`
2. **Monitor**: `sspawn --watch <session_id>`
3. **Review**: Check `~/.sspawn/<session_id>/report.log`

---

## Modes

sspawn supports five operating modes, each tailored to a specific workflow pattern.

### Mode Selection

| Mode | Flag | Use Case |
|------|------|----------|
| Generic | `--generic` | Launcher script submits full DAG upfront |
| Chain | `--chain` | Each job submits the next step |
| Nextflow | `--nextflow` | Nextflow pipelines |
| Snakemake | `--snakemake` | Snakemake workflows |
| Bio-pype | `--biopype` | bio-pype pipelines |

**Auto-detection**: If no mode flag is provided, sspawn reads the script and detects workflow engine keywords. If none found, defaults to `--generic`.

---

### Generic Mode

**Use case**: A launcher script that submits an entire job DAG upfront using `sbatch` with dependencies.

```bash
sspawn --generic launcher.sh
```

**How it works**:
1. sspawn sets up an sbatch shim (interceptor)
2. Runs the launcher script locally
3. Shim captures all `sbatch` calls and records them in `tree.tsv`
4. sspawn monitors all submitted jobs
5. If a job is PREEMPTED/TIMEOUT, sspawn respawns it with updated dependencies

**Example launcher script**:
```bash
#!/bin/bash
JOB_A=$(sbatch --parsable step_a.sh)
JOB_B=$(sbatch --parsable --dependency=afterok:$JOB_A step_b.sh)
JOB_C=$(sbatch --parsable --dependency=afterok:$JOB_B step_c.sh)
```

**Shim mechanism**:
- Creates `~/.sspawn/<session>/shim/sbatch`
- Prepends shim directory to PATH
- All `sbatch` calls go through shim, which:
  - Forwards to real sbatch
  - Records job ID, script, dependencies in `tree.tsv`

---

### Chain Mode

**Use case**: A self-submitting pipeline where each Slurm job submits the next step before exiting.

```bash
sspawn --chain step_a.sh
```

**How it works**:
1. sspawn submits `step_a.sh` as root job with shim in PATH
2. When `step_a.sh` runs, it calls `sbatch step_b.sh`
3. Shim intercepts this call, records in `tree.tsv`, adds `submitter_jobid`
4. If any job is PREEMPTED/TIMEOUT, sspawn respawns it
5. Orphaned pending jobs (depending on old job ID) are detected

**Requirements**:
- Script must be a Slurm batch script (with `#SBATCH` directives)
- Jobs must call `sbatch` via PATH (not `/usr/bin/sbatch`)
- Jobs must not use `--export=NONE` or reset PATH
- Shared filesystem required

**Example chain scripts**:
```bash
# step_a.sh
#!/bin/bash
#SBATCH --job-name=step_a
#SBATCH --time=01:00:00
echo "Running step A"
# Submit next step
sbatch step_b.sh
```

**Warning banner** (shown at startup):
```
┌─────────────────────────────────────────────────────────────┐
│  sspawn --chain (beta)                                      │
│  Requirements: shared filesystem, sbatch via PATH,          │
│  no --export=NONE                                           │
└─────────────────────────────────────────────────────────────┘
```

---

### Nextflow Mode

**Use case**: Nextflow pipelines. sspawn acts as a lightweight supervisor (nanny) that monitors the controller job and resumes with `-resume` after interruptions.

```bash
# Launch mode (beta)
sspawn --nextflow run_nf.sh

# Attach mode (recommended)
sspawn --nextflow --attach-session <SESSION_ID> --cmd "nextflow run main.nf -profile slurm"
sspawn --nextflow --attach-run <RUN_NAME> --cmd "nextflow run main.nf -profile slurm"
```

**Design principle**: sspawn does NOT:
- Parse Nextflow's DAG
- Track individual process jobs
- Interfere with Nextflow's workflow logic
- Manage `work/` directory

sspawn ONLY:
- Monitors the pipeline controller job
- Resumes with `nextflow run ... -resume <session-id>` after TIMEOUT/PREEMPTED

**Source of truth**: Nextflow's own tracking (`nextflow log`, `work/`, `.nextflow.log`)

#### Launch Mode (Beta)

```bash
sspawn --nextflow run_nf.sh
```

1. Submits `run_nf.sh` as Slurm job
2. Tries to discover session ID from `nextflow log`
3. If TIMEOUT/PREEMPTED: resumes with `-resume <session-id>`

**Limitation**: Session ID discovery depends on `nextflow log` seeing the session. May fail if:
- Multiple Nextflow runs start simultaneously
- `nextflow log` is slow or stale
- Controller dies before Nextflow creates session

#### Attach Mode (Recommended)

```bash
sspawn --nextflow --attach-session abc123 --cmd "nextflow run main.nf -profile slurm"
```

1. Validates session exists via `nextflow log`
2. Uses explicit session ID (no discovery needed)
3. Monitors and resumes as needed

**Why `--cmd` is required**: Nextflow doesn't save the original command, so sspawn needs it to build the resume command.

**Important**: `--cmd` should match the original launch command as closely as possible. Environment variables, relative paths, or `module load` statements may behave differently on resume.

#### Nextflow CLI Flags

| Flag | Description |
|------|-------------|
| `--nextflow`, `--nf` | Enable Nextflow mode |
| `--attach-session ID` | Attach to existing session via Nextflow session ID |
| `--attach-run NAME` | Attach via run name (resolves to session ID) |
| `--cmd "COMMAND"` | Original Nextflow command (required for attach) |
| `--resume-only` | Skip launching, immediately resume |

#### Nextflow State File

Stored in `~/.sspawn/<session>/nextflow.json`:

```json
{
  "session_id": "abc123",
  "run_name": "curious_einstein",
  "command": "nextflow run main.nf -profile slurm",
  "resume_count": 1,
  "max_respawn": 5,
  "head_job_id": "12345678",
  "work_dir": "/home/user/pipeline"
}
```

#### Nextflow Release Status

| Mode | Status | Notes |
|------|--------|-------|
| Attach mode | ✅ Production-ready | Uses explicit session ID |
| Launch mode | ⚠️ Beta | Depends on session ID discovery |

---

### Snakemake Mode

**Use case**: Snakemake workflows. sspawn monitors the controller and resumes with `--rerun-incomplete`.

```bash
sspawn --snakemake run_snake.sh
```

**How it works**:
1. Submits script as Slurm job
2. Monitors controller job
3. If TIMEOUT/PREEMPTED: creates respawn script with `--rerun-incomplete` flag
4. Submits respawn script

**Resume strategy**: Injects `--rerun-incomplete` into snakemake command.

---

### Bio-pype Mode

**Use case**: bio-pype pipelines. sspawn monitors the controller and resumes with `pype resume`.

```bash
# Launch mode
sspawn --biopype run_pype.sh

# Attach to existing run (with explicit runtime YAML)
sspawn --biopype --runtime-yaml /path/to/pipeline_runtime.yaml

# Check status only (read-only, no monitoring)
sspawn --biopype --status --runtime-yaml /path/to/pipeline_runtime.yaml

# Resume with force-errors (retry failed tasks)
sspawn --biopype --force-errors run_pype.sh

# Resume with different queue
sspawn --biopype --queue gpu run_pype.sh
```

**Design principle**: sspawn supervises only the controller job and never touches bio-pype's internal DAG. The pipeline manages its own task dependencies and state.

**Source of truth**: `pipeline_runtime.yaml` - bio-pype's runtime state file that tracks task completion, failures, and dependencies.

#### How Bio-pype Mode Works

1. **Launch**: sspawn submits the launch script as a Slurm job
2. **Discovery**: After launch, sspawn searches for `pipeline_runtime.yaml`:
   - First in `$PYPE_LOGDIR` (if set)
   - Then in `~/.bio_pype/logs/`
   - Finds the most recent YAML newer than session start
3. **Monitor**: Watches the controller job state
4. **Resume**: On TIMEOUT/PREEMPTED, executes `pype resume <runtime_yaml>`
5. **Complete**: When controller completes AND pipeline is done

#### Bio-pype CLI Flags

| Flag | Description |
|------|-------------|
| `--biopype`, `--bp` | Enable bio-pype mode |
| `--runtime-yaml PATH` | Explicit path to pipeline_runtime.yaml (skips autodiscovery) |
| `--force-errors` | Use `pype resume --force-errors` to retry failed tasks |
| `--force-all` | Use `pype resume --force-all` to rerun everything |
| `--queue QUEUE` | Override queue: `pype resume --queue QUEUE` |
| `--status` | Show pipeline status and exit (read-only) |

#### Resume Policies

| Policy | Flag | Behavior |
|--------|------|----------|
| Conservative | (default) | Only resume incomplete tasks |
| Force Errors | `--force-errors` | Retry failed tasks |
| Force All | `--force-all` | Rerun everything |

**Note**: `--force-errors` and `--force-all` are mutually exclusive.

#### Runtime YAML Discovery

When you don't specify `--runtime-yaml`, sspawn auto-discovers it:

```
Search order:
1. $PYPE_LOGDIR/pipeline_runtime.yaml
2. ~/.bio_pype/logs/*/pipeline_runtime.yaml (most recent)
3. ./pipeline_runtime.yaml
```

Only files created AFTER the sspawn session started are considered.

#### Bio-pype Status Output

With `--status`:

```
Pipeline: my_analysis
Status: RUNNING

Tasks:
  completed: 45
  running: 3
  pending: 12
  failed: 0
  total: 60

Progress: 75%
```

#### Bio-pype Examples

```bash
# Example 1: Simple launch with monitoring
sspawn --biopype run_pipeline.sh

# Example 2: Attach to existing run
# (when pipeline was started without sspawn)
sspawn --biopype --runtime-yaml ~/.bio_pype/logs/20260330/pipeline_runtime.yaml

# Example 3: Check status without monitoring
sspawn --biopype --status --runtime-yaml /path/to/pipeline_runtime.yaml

# Example 4: Force retry of failed tasks
sspawn --biopype --force-errors --runtime-yaml /path/to/pipeline_runtime.yaml

# Example 5: Run on GPU queue
sspawn --biopype --queue gpu run_pipeline.sh
```

#### Bio-pype Log Events

In `report.log`:

```
2026-03-30T14:30:00  biopype  SESSION_START       mode=biopype
2026-03-30T14:30:05  biopype  RUNTIME_DISCOVERED  path=/home/user/.bio_pype/logs/pipeline_runtime.yaml
2026-03-30T14:30:10  biopype  HEAD_RUNNING        jobid=12345
2026-03-30T16:00:00  biopype  HEAD_TERMINAL       jobid=12345 state=TIMEOUT
2026-03-30T16:00:01  biopype  PIPELINE_INCOMPLETE tasks_remaining=15
2026-03-30T16:00:02  biopype  RESUME              cmd="pype resume /path/to/runtime.yaml"
2026-03-30T16:00:03  biopype  RESPAWN             old=12345 new=12350
2026-03-30T18:00:00  biopype  PIPELINE_COMPLETE   tasks=60
2026-03-30T18:00:01  biopype  DONE                All tasks completed
```

---

## CLI Reference

### Global Options

```
sspawn [OPTIONS] [SCRIPT] [ARGS...]

OPTIONS:
  -v, --verbose          Verbose output
  -d, --daemon           Run in background (detached from terminal)
  --dry-run              Show what would be done without executing
  --poll <SECONDS>       Polling interval [default: 30]
  --max-respawn <N>      Maximum respawns per job [default: 5]
  --use-efficiency       Track CPU/memory efficiency
  --use-markdown         Generate markdown report

MODE FLAGS:
  --generic              Force generic mode
  --chain                Force chain mode
  --nextflow, --nf       Force Nextflow mode
  --snakemake, --sm      Force Snakemake mode
  --biopype, --bp        Force bio-pype mode

SESSION MANAGEMENT:
  --list                 List all sessions
  --watch <SESSION_ID>   Follow a running session

ORPHAN HANDLING:
  --cancel-orphan        Auto-cancel PENDING orphans
  --restart-chain        Cancel all and restart from root
```

### Exit Codes

| Code | Meaning |
|------|---------|
| 0 | Success - all jobs completed |
| 1 | Error - configuration or runtime error |
| 2 | Partial failure - some jobs failed |

---

## Session Management

### Session Directory

Each sspawn run creates a session directory:

```
~/.sspawn/<session_id>/
├── session.conf      # Session configuration
├── tree.tsv          # Job DAG (jobid, script, deps, state, etc.)
├── report.log        # Event log with timestamps
├── status            # Live status (for --watch)
├── sspawn.pid        # Process ID
├── shim/             # sbatch interceptor (generic/chain modes)
│   └── sbatch
└── nextflow.json     # Nextflow state (if nextflow mode)
```

### Session ID Format

Session IDs are timestamps: `YYYYMMDD_HHMMSS`

Example: `20260330_143052`

### Listing Sessions

```bash
sspawn --list
```

Output:
```
SESSION           MODE       STARTED              JOBS  STATUS
20260330_143052   nextflow   2026-03-30 14:30:52  3     RUNNING
20260329_091500   generic    2026-03-29 09:15:00  12    COMPLETED
```

### Watching a Session

```bash
sspawn --watch 20260330_143052
```

Live output updates every poll interval, showing:
- Session info (mode, elapsed time)
- Job states
- Respawn counts
- Current activity

Press `q` to quit, `r` to refresh.

---

## Job State Handling

### State Categories

| Category | States | Behavior |
|----------|--------|----------|
| Terminal (success) | COMPLETED | Done, no action |
| Terminal (failure) | FAILED, CANCELLED | Done, no retry |
| Recoverable | PREEMPTED, TIMEOUT | **Respawn** |
| Transitional | PENDING, RUNNING, REQUEUED | Monitor |

### Respawn Logic

When a job reaches PREEMPTED or TIMEOUT:

1. Log the event
2. Check respawn count against `--max-respawn`
3. If allowed:
   - Prepare respawn arguments (mode-specific)
   - Submit new job
   - Record `respawn_of` relationship
4. If max reached:
   - Log `MAX_RESPAWN_REACHED`
   - Mark as terminal

### REQUEUED Jobs

REQUEUED jobs are monitored but NOT respawned - SLURM handles requeuing internally.

---

## Orphan Handling

### What is an Orphan?

When a parent job is respawned, its children become "orphans" - they depend on the old job ID that will never complete.

Example:
```
Job A (12345) → PREEMPTED → Respawned as A' (12350)
Job B (12346) depends on afterok:12345 → ORPHAN (will never start)
```

### Orphan Modes

| Mode | Flag | Behavior |
|------|------|----------|
| Mark only | (default) | Mark as ORPHAN, user cancels manually |
| Cancel pending | `--cancel-orphan` | Auto-cancel PENDING orphans |
| Restart chain | `--restart-chain` | Cancel all, restart from root |

### Important Safety Rule

**sspawn never cancels RUNNING jobs** unless explicitly requested. Even with `--cancel-orphan`:
- PENDING orphans → cancelled
- RUNNING orphans → marked only (ORPHAN_RUNNING_MARKED)

---

## Architecture

### Component Overview

```
┌─────────────────────────────────────────────────────────────┐
│                        sspawn                                │
├─────────────────────────────────────────────────────────────┤
│  Config    │  Session   │  Monitor   │  Report   │  Watch   │
│  (CLI)     │  (State)   │  (Loop)    │  (Log)    │  (TUI)   │
├─────────────────────────────────────────────────────────────┤
│  Mode      │  Tree      │  Slurm     │  Shim     │          │
│  (Detect)  │  (DAG)     │  (API)     │  (Intercept)         │
└─────────────────────────────────────────────────────────────┘
```

### Key Modules

| Module | File | Purpose |
|--------|------|---------|
| Config | `config.rs` | CLI parsing, validation |
| Mode | `mode.rs` | Mode detection and properties |
| Session | `session.rs` | Session lifecycle, persistence |
| Tree | `tree.rs` | Job DAG management |
| Monitor | `monitor.rs` | Monitoring loops (nanny, generic, nextflow) |
| Slurm | `slurm.rs` | SLURM command wrappers |
| Shim | `shim.rs` | sbatch interceptor |
| Report | `report.rs` | Status and log writing |
| Watch | `watch.rs` | Live session viewer |
| Nextflow | `nextflow.rs` | Nextflow-specific logic |
| BioPype | `biopype.rs` | bio-pype-specific logic |

### Tree.tsv Schema

11-column TSV file tracking job DAG:

```
JOBID    SCRIPT    ARGS    DEPS    STATE    PARENT    EFF_CPU    EFF_MEM    EFF_WALL    RESPAWN_OF    SUBMITTER
12345    step_a    ...     ...     RUNNING  ...       ...        ...        ...         ...           root
12346    step_b    ...     12345   PENDING  ...       ...        ...        ...         ...           12345
```

### Event Log Format

`report.log` format:
```
TIMESTAMP           MODE       EVENT              DETAILS
2026-03-30T14:30:00 nextflow   SESSION_START      mode=nextflow attach=true session_id=abc123
2026-03-30T14:35:00 nextflow   CONTROLLER_INTERRUPTED jobid=12345 state=TIMEOUT
2026-03-30T14:35:01 nextflow   RESUME             cmd="nextflow run main.nf -resume abc123"
```

---

## Troubleshooting

### Common Issues

#### "No jobs were submitted"

**Cause**: In generic/chain mode, the shim didn't intercept any sbatch calls.

**Solutions**:
1. Verify script calls `sbatch` (not a wrapper)
2. Check PATH includes shim directory
3. Don't use `--export=NONE` in sbatch

#### "Session ID not discovered" (Nextflow)

**Cause**: `nextflow log` didn't show the session.

**Solutions**:
1. Use attach mode with explicit session ID
2. Check `nextflow log` manually
3. Wait longer before controller dies

#### "Max respawn reached"

**Cause**: Job failed too many times.

**Solutions**:
1. Increase `--max-respawn`
2. Investigate why job keeps failing
3. Check SLURM logs for the job

#### Orphan jobs stuck in PENDING

**Cause**: Parent was respawned, children depend on old job ID.

**Solutions**:
1. Use `--cancel-orphan` to auto-cancel
2. Manually `scancel` orphaned jobs
3. Use `--restart-chain` to restart everything

### Debug Mode

```bash
sspawn --verbose --dry-run my_script.sh
```

- `--verbose`: Show detailed progress
- `--dry-run`: Don't actually submit jobs

### Log Locations

| Log | Location | Content |
|-----|----------|---------|
| sspawn events | `~/.sspawn/<session>/report.log` | All sspawn events |
| sspawn status | `~/.sspawn/<session>/status` | Current state |
| Slurm output | Check sbatch `--output` | Job stdout/stderr |
| Nextflow | `.nextflow.log` | Nextflow internal log |

---

## Examples

### Example 1: Simple Generic Pipeline

```bash
# launcher.sh
#!/bin/bash
A=$(sbatch --parsable preprocess.sh)
B=$(sbatch --parsable --dependency=afterok:$A analyze.sh)
C=$(sbatch --parsable --dependency=afterok:$B report.sh)
echo "Submitted: $A -> $B -> $C"

# Run with sspawn
sspawn --generic launcher.sh
```

### Example 2: Nextflow with Attach

```bash
# First, start pipeline normally
sbatch run_nf.sh

# Get session ID
nextflow log
# abc123  curious_einstein  2026-03-30 14:30  -  ...

# Attach sspawn
sspawn --nextflow --attach-session abc123 \
  --cmd "nextflow run main.nf -profile slurm" \
  --daemon
```

### Example 3: Chain Mode

```bash
# step1.sh
#!/bin/bash
#SBATCH --job-name=step1
#SBATCH --time=01:00:00
echo "Step 1"
sbatch step2.sh

# step2.sh
#!/bin/bash
#SBATCH --job-name=step2
#SBATCH --time=01:00:00
echo "Step 2"
sbatch step3.sh

# Run with sspawn
sspawn --chain step1.sh
```

### Example 4: Bio-pype with Force Errors

```bash
# Initial run failed, retry with force-errors
sspawn --biopype --force-errors \
  --runtime-yaml ~/.bio_pype/logs/pipeline_runtime.yaml
```

### Example 5: Background with Monitoring

```bash
# Start in background
sspawn --daemon --nextflow run_nf.sh

# Output shows session ID
# sspawn: session 20260330_143052 started

# Monitor from another terminal
sspawn --watch 20260330_143052

# Or check log directly
tail -f ~/.sspawn/20260330_143052/report.log
```

---

## Appendix

### Environment Variables

| Variable | Purpose |
|----------|---------|
| `SLURM_JOB_ID` | Used by shim to track submitter |
| `SSPAWN_SESSION` | Session ID (set by sspawn) |
| `SSPAWN_SHIM_ACTIVE` | Guard against double-wrapping |
| `SSPAWN_REAL_SBATCH` | Path to real sbatch |

### Dependencies

```toml
[dependencies]
clap = "4.5"           # CLI parsing
anyhow = "1.0"         # Error handling
tokio = "1"            # Async runtime
chrono = "0.4"         # Date/time
serde = "1.0"          # Serialization
serde_json = "1.0"     # JSON
serde_yaml = "0.9"     # YAML (bio-pype)
regex = "1"            # Pattern matching
crossterm = "0.28"     # Terminal (watch mode)
```

### Building for Older Rust

Minimum supported Rust version: 1.75.0

```bash
# Check your version
rustc --version

# Build with specific version
cargo +1.75.0 build --release
```

---

## Changelog

### v1.0.0 (March 2026)

**Features**:
- ✅ Generic mode with sbatch shim
- ✅ Chain mode for self-submitting pipelines
- ✅ Nextflow mode (attach + launch)
- ✅ Snakemake mode
- ✅ Bio-pype mode
- ✅ Orphan detection and handling
- ✅ Session persistence and watch mode
- ✅ Daemon mode

**Nextflow-specific**:
- ✅ Attach mode (production-ready)
- ✅ Launch mode with session discovery (beta)
- ✅ Resume with explicit session ID
- ✅ Working directory preserved on resume

---

## License

Internal use only. Check with your organization for redistribution policies.

---

## Support

For issues or questions:

1. Check [Troubleshooting](#troubleshooting) section
2. Review `~/.sspawn/<session>/report.log`
3. Verify SLURM commands work directly
4. Contact HPC Operations Team

---

*sspawn - Part of the sling-rs suite for BRIC HPC cluster*
