# sspawn --chain Mode

> **Beta Feature**: `--chain` is intended for self-submitting Slurm job chains on shared filesystems, where child jobs are launched through `sbatch` resolved via `PATH`. It is beta and intentionally conservative in how it handles recovery and orphaned jobs.

## Overview

Chain mode (`--chain`) monitors self-submitting Slurm pipelines where each job submits the next step.

**Key difference from `--generic`:**
- `--generic`: Input is a **launcher script** that submits all jobs
- `--chain`: Input is the **root Slurm job**; each job can sbatch the next

## How It Works

```
┌─────────────────────────────────────────────────────────────────┐
│  User runs: sspawn --chain step_A.sh                            │
├─────────────────────────────────────────────────────────────────┤
│  1. sspawn creates session ~/.sspawn/<session>/                 │
│  2. sspawn creates shim at ~/.sspawn/<session>/shim/sbatch     │
│  3. sspawn submits step_A.sh with:                             │
│     sbatch --export=ALL,PATH="shim:$PATH",SSPAWN_*=... step_A  │
│  4. step_A runs on compute node with shimmed PATH              │
│  5. step_A calls: sbatch step_B.sh                             │
│     └─ shim intercepts, registers job, propagates environment  │
│  6. step_B runs, calls: sbatch step_C.sh                       │
│     └─ shim intercepts again                                    │
│  7. sspawn monitors all jobs, respawns if preempted/timeout    │
└─────────────────────────────────────────────────────────────────┘
```

## Example Pipeline

**step_A.sh:**
```bash
#!/bin/bash
#SBATCH --job-name=step_A
#SBATCH --time=1:00:00

echo "Running step A..."
# ... do work ...

# Submit next step
sbatch --dependency=afterok:$SLURM_JOB_ID step_B.sh
```

**step_B.sh:**
```bash
#!/bin/bash
#SBATCH --job-name=step_B
#SBATCH --time=2:00:00

echo "Running step B..."
# ... do work ...

# Submit next step
sbatch --dependency=afterok:$SLURM_JOB_ID step_C.sh
```

**step_C.sh:**
```bash
#!/bin/bash
#SBATCH --job-name=step_C
#SBATCH --time=0:30:00

echo "Running step C (final)..."
# ... do work ...
```

**Usage:**
```bash
sspawn --chain step_A.sh
```

## Requirements

### 1. Shared Filesystem
The cluster must have a shared home directory (NFS or similar) because:
- The shim lives in `~/.sspawn/<session>/shim/`
- Jobs on different nodes must access the same shim

### 2. sbatch via PATH
Scripts must call `sbatch` without an absolute path:
```bash
# ✓ GOOD - uses PATH, shim intercepts
sbatch step_B.sh

# ✗ BAD - bypasses shim
/usr/bin/sbatch step_B.sh
```

### 3. No PATH Reset
Scripts must not completely overwrite PATH:
```bash
# ✗ BAD - removes shim from PATH
export PATH=/usr/bin:/bin
sbatch step_B.sh
```

### 4. No --export=NONE
Jobs must allow environment propagation:
```bash
# ✗ BAD - blocks SSPAWN_* variables
#SBATCH --export=NONE
```

## Shim Protections

The shim includes several protections:

### Double-Wrap Guard
```bash
if [[ "$SSPAWN_SHIM_ACTIVE" == "1" ]]; then
    exec "$SSPAWN_REAL_SBATCH" "$@"
fi
export SSPAWN_SHIM_ACTIVE=1
```

### Real sbatch via Environment
```bash
SSPAWN_REAL_SBATCH=/usr/bin/sbatch
"$SSPAWN_REAL_SBATCH" "$@"
```
Never searches PATH for sbatch - uses explicit path.

### Forced --parsable
The shim adds `--parsable` if not present for reliable job ID extraction.

## DAG Tracking

The shim records:
- `jobid`: New job ID
- `submitter`: Which job called sbatch (`SLURM_JOB_ID` or "root")
- `deps`: Dependency string
- `parent`: Extracted from `afterok:NNN` or `afterany:NNN`

This allows sspawn to reconstruct the DAG even when jobs are submitted incrementally.

## Respawn Behavior

Same as generic mode:

1. **Recoverable states** (PREEMPTED, TIMEOUT): Job is respawned
2. **Orphan handling**: Children of respawned jobs become orphans
3. **Chain continuation**: New respawned job will submit new children when it runs

### Example: B times out after submitting C

```
Timeline:
  A (COMPLETED)
  └─ B (RUNNING) → submits C → B (TIMEOUT)
     └─ C (PENDING, depends on old B)

sspawn:
  1. Detects B TIMEOUT
  2. Marks C as ORPHAN
  3. Respawns B → new_B
  4. new_B runs, submits new_C
     └─ new_C depends on new_B
```

## Limitations

### Not Supported
- `sbatch --wrap="..."` with nested sbatch calls
- Scripts that reset PATH completely
- Scripts using absolute `/usr/bin/sbatch`
- `#SBATCH --export=NONE`
- Non-shared filesystems

### Partially Supported
- Job arrays: Each task sees the shim, but may cause duplicate registrations
- Non-bash shells: Works if PATH propagation is standard

## Comparison: --generic vs --chain

| Feature | --generic | --chain |
|---------|-----------|---------|
| Input | Launcher script | Root Slurm job |
| DAG construction | All at once | Incremental |
| Runs on | Login node | Compute nodes |
| Environment | Modified locally | Propagated via sbatch |
| Use case | Controller pattern | Self-submitting pattern |

## Debugging

### Verbose Mode
```bash
sspawn --chain -v step_A.sh
```

### Dry Run
```bash
sspawn --chain --dry-run step_A.sh
```

### Check Logs
```bash
cat ~/.sspawn/<session>/report.log
cat ~/.sspawn/<session>/tree.tsv
```

### Verify Shim
```bash
cat ~/.sspawn/<session>/shim/sbatch
```

## Environment Variables

Set by sspawn in chain mode jobs:

| Variable | Purpose |
|----------|---------|
| `SSPAWN_SESSION` | Session ID |
| `SSPAWN_SHIM_DIR` | Path to shim directory |
| `SSPAWN_REAL_SBATCH` | Path to real sbatch |
| `SSPAWN_SHIM_ACTIVE` | Guard against double-wrap |
| `PATH` | Shim prepended to PATH |

## Beta Release Checklist

### What Works
- ✅ Root job submission with environment propagation
- ✅ Shim intercepts child sbatch calls
- ✅ DAG reconstruction via `submitter_jobid`
- ✅ Atomic writes to tree.tsv (flock)
- ✅ Guard against shim recursion
- ✅ Forced `--parsable` for reliable job ID parsing
- ✅ Orphan handling: PENDING cancelled, RUNNING preserved
- ✅ REQUEUED jobs monitored but not respawned
- ✅ Max respawn limit enforced

### Known Limitations (v1 Beta)
- ⚠️ `sbatch --wrap` with nested sbatch: limited support
- ⚠️ `#SBATCH --export=NONE`: breaks environment propagation
- ⚠️ Scripts that reset PATH: shim bypassed
- ⚠️ `/usr/bin/sbatch` absolute path: shim bypassed
- ⚠️ Job arrays submitting children: may cause duplicates
- ⚠️ Non-shared filesystem: shim not accessible

### Log Events
| Event | Meaning |
|-------|---------|
| `LAUNCH_CHAIN` | Root job submitted |
| `ROOT_SUBMITTED` | Root job registered |
| `SUBMIT` | Child job intercepted by shim |
| `RESPAWN` | Job respawned after PREEMPTED/TIMEOUT |
| `RESPAWN_DRY` | Respawn simulated (--dry-run) |
| `ORPHAN_PENDING_MARKED` | Pending orphan marked (default mode) |
| `ORPHAN_PENDING_CANCELLED` | Pending orphan auto-cancelled |
| `ORPHAN_RUNNING_MARKED` | Running orphan preserved |
| `ORPHAN_RESTART_CHAIN` | Orphan in restart-chain mode |

### Testing Checklist
Before production use, verify:
- [ ] Simple chain A→B→C completes normally
- [ ] B timeout before submitting C: B respawns, new C submitted
- [ ] B timeout after submitting C: C becomes orphan
- [ ] `--cancel-orphan` cancels PENDING but not RUNNING
- [ ] `--max-respawn` limit works
- [ ] Concurrent submits don't corrupt tree.tsv
- [ ] `sspawn --watch` shows correct DAG state

### When to Use Each Mode

| Scenario | Recommended Mode |
|----------|------------------|
| Nextflow pipeline | `--nextflow` |
| Snakemake pipeline | `--snakemake` |
| bio-pype pipeline | `--biopype` |
| Launcher script submits all jobs | `--generic` |
| Each job submits the next | `--chain` |
