# Nextflow Mode Documentation

## Overview

In Nextflow mode, sspawn acts as a **lightweight supervisor** (nanny) for Nextflow pipelines. It does NOT:
- Parse Nextflow's DAG
- Track individual process jobs
- Interfere with Nextflow's workflow logic
- Manage `work/` directory

It ONLY:
- Monitors the pipeline controller job
- Resumes execution with `-resume <session-id>` after interruptions

**Source of truth**: Nextflow's own tracking (`nextflow log`, `work/`, `.nextflow.log`)

> ⚠️ **Important**: Attach mode is more reliable than launch mode because it uses an explicit session ID rather than post-hoc discovery.

## Usage

### Launch Mode (new pipeline run)

```bash
# Basic usage
sspawn --nextflow run_nf.sh

# With arguments
sspawn --nextflow run_nf.sh -profile slurm -c custom.config
```

sspawn will:
1. Submit `run_nf.sh` as a Slurm job
2. Monitor the controller job
3. Try to discover session ID from `nextflow log`
4. If TIMEOUT/PREEMPTED: resume with `-resume <session-id>`

> ⚠️ **Launch mode limitation**: Session ID discovery depends on `nextflow log` seeing the session after it starts. If discovery fails, resume won't work. Use attach mode for critical pipelines.

### Attach Mode (existing run) - **RECOMMENDED**

Attach to an existing Nextflow run that's already in progress or was interrupted:

```bash
# Attach via session ID (most reliable)
sspawn --nextflow --attach-session abc123 --cmd "nextflow run main.nf -profile slurm"

# Attach via run name
sspawn --nextflow --attach-run curious_einstein --cmd "nextflow run main.nf -profile slurm"
```

**Why `--cmd` is required**: Nextflow doesn't save the original command, so sspawn needs it to build the resume command.

> ⚠️ **Important**: `--cmd` should match the original launch command as closely as possible. If the original command used environment variables, relative paths, or `module load`, the resume may behave differently. For best results, use absolute paths and explicit configuration.

### Resume-Only Mode

Immediately trigger a resume without running a new pipeline:

```bash
sspawn --nextflow --attach-session abc123 --cmd "nextflow run main.nf" --resume-only
```

## CLI Flags

| Flag | Description |
|------|-------------|
| `--nextflow`, `--nf` | Enable Nextflow mode |
| `--attach-session ID` | Attach to existing session via Nextflow session ID |
| `--attach-run NAME` | Attach via run name (resolves to session ID) |
| `--cmd "COMMAND"` | Original Nextflow command (required for attach) |
| `--resume-only` | Skip launching, immediately resume |

## How It Works

### Session ID Discovery

When you launch a new run, sspawn:
1. Runs your script
2. Tries to extract session ID from Nextflow output
3. Falls back to `nextflow log` to find recent sessions
4. Stores session ID in `~/.sspawn/<session>/nextflow.json`

### Resume Logic

When the controller job is interrupted:

1. **TIMEOUT/PREEMPTED** → Resume:
   ```
   nextflow run main.nf -profile slurm -resume abc123
   ```

2. **FAILED** → Do NOT resume (Nextflow itself failed)

3. **COMPLETED** → Check `nextflow log` for pipeline status:
   - Pipeline complete → Done
   - Pipeline incomplete → Resume

### State File

Nextflow state is saved in `~/.sspawn/<session>/nextflow.json`:

```json
{
  "session_id": "abc123",
  "run_name": "curious_einstein",
  "command": "nextflow run main.nf -profile slurm",
  "resume_count": 2,
  "max_respawn": 5,
  "head_job_id": "12345678"
}
```

## Examples

### Example 1: Simple Launch

```bash
# Your wrapper script run_nf.sh:
#!/bin/bash
#SBATCH --job-name=nf_pipeline
#SBATCH --time=24:00:00
nextflow run main.nf -profile slurm

# Launch with sspawn
sspawn --nextflow run_nf.sh
```

### Example 2: Attach After Interruption

```bash
# Pipeline was interrupted, you know the session ID
sspawn --nextflow --attach-session abc123 --cmd "nextflow run main.nf -profile slurm"

# Or find the run name from nextflow log
nextflow log
# abc123  curious_einstein  ...

sspawn --nextflow --attach-run curious_einstein --cmd "nextflow run main.nf -profile slurm"
```

### Example 3: Background Monitoring

```bash
# Run sspawn as daemon
sspawn --nextflow run_nf.sh --daemon

# Check status
sspawn --watch <session_id>
```

## Watch Output

```
Session: 20260330_120000
Mode: nextflow
Elapsed: 01:23:45

Nextflow Session: abc123
Run Name: curious_einstein
Resume Count: 1 / 5
Controller Job: 12345678 (RUNNING)

Pipeline Status: RUNNING

Jobs:
  12345678 RUNNING
  12345670 COMPLETED
```

## Logging

Events in `report.log`:

```
# Launch mode
2026-03-30T12:00:00  nextflow  SESSION_START  mode=nextflow attach=false
2026-03-30T12:00:01  nextflow  SESSION_ID_PENDING  Waiting for session ID discovery
2026-03-30T12:05:00  nextflow  SESSION_ID_DISCOVERED  session_id=abc123 run_name=curious_einstein
2026-03-30T14:30:00  nextflow  CONTROLLER_INTERRUPTED  jobid=12345678 state=TIMEOUT
2026-03-30T14:30:01  nextflow  RESUME  cmd="nextflow run main.nf -profile slurm -resume abc123"
2026-03-30T14:30:02  nextflow  RESPAWN  old=12345678 new=12345679 resume_count=1

# Attach mode
2026-03-30T12:00:00  nextflow  SESSION_START  mode=nextflow attach=true session_id=abc123
2026-03-30T12:00:01  nextflow  ATTACH_RUN_RESOLVED  run_name=curious_einstein session_id=abc123
2026-03-30T12:00:02  nextflow  NEXTFLOW_SESSION  session_id=abc123 status=RUNNING run_name=curious_einstein

# Skip cases
2026-03-30T14:30:00  nextflow  RESUME_SKIP  jobid=12345678 reason=session_id_not_discovered
2026-03-30T14:30:00  nextflow  MAX_RESPAWN_REACHED  jobid=12345678 max=5

# Completion
2026-03-30T16:00:00  nextflow  NEXTFLOW_COMPLETE  session_id=abc123 status=COMPLETED
2026-03-30T16:00:01  nextflow  DONE  Nextflow run complete
```

## Limitations

1. **Session ID discovery (launch mode)**: 
   - Discovery depends on `nextflow log` seeing the session
   - May fail if multiple Nextflow runs start simultaneously
   - May fail if controller dies before Nextflow creates session
   - **Recommendation**: Use attach mode for critical pipelines

2. **Run name ambiguity**:
   - If multiple runs have the same name, `--attach-run` will fail
   - Use `--attach-session` with explicit session ID instead

2. **No process-level tracking**: sspawn doesn't know which Nextflow processes completed. It relies on `nextflow log` for pipeline status.

3. **Shared filesystem required**: Resume works via `-resume`, which needs access to `work/` directory.

4. **Command must be complete**: The `--cmd` must include all necessary flags (`-profile`, `-c`, etc.)

## Best Practices

1. **Use wrapper scripts**: Instead of inline `nextflow run`, create a bash script with all settings.

2. **Set reasonable `--max-respawn`**: Default is 5. For very long pipelines, increase if needed.

3. **Check `nextflow log` manually**: If something seems wrong, verify pipeline state with `nextflow log <session-id>`.

4. **Use `--daemon` for long runs**: Detaches from terminal, survives SSH disconnection.

## Troubleshooting

### "Session not found"

```bash
# Verify session exists
nextflow log | grep <session_id>
```

### "Cannot resume: original command required"

In attach mode, you must provide `--cmd` with the full Nextflow command.

### Pipeline keeps restarting

Check if Nextflow is failing (not timing out). Look at:
- `~/.sspawn/<session>/report.log`
- Nextflow's `.nextflow.log`

### Max respawn reached

Increase limit:
```bash
sspawn --nextflow run_nf.sh --max-respawn 10
```

---

## Release Status

| Mode | Status | Notes |
|------|--------|-------|
| **Attach mode** | ✅ Production-ready | Uses explicit session ID, most reliable |
| **Launch mode** | ⚠️ Beta | Depends on session ID discovery via `nextflow log` |

### Recommendations

1. **For critical pipelines**: Use attach mode with explicit session ID
2. **For development/testing**: Launch mode is fine
3. **Always verify**: Check `report.log` to confirm session ID was discovered

---

*sspawn monitors the Nextflow controller and resumes execution using `-resume` after interruptions such as timeout or preemption. It does not manage the workflow itself.*
