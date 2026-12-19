'use client';

/*
 * First-person / over-the-shoulder locomotion rig for possession mode:
 * movement, collision, sitting, door proximity and the camera views.
 */
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  cameraSafe, circleHitsBox, doorBox, findFreeNear, locationFor, nearestSittable, sitPoint, standFor,
} from './possessionWorld';

const TAU = Math.PI * 2;

function dampAngle(cur, target, lambda, dt) {
  const d = ((target - cur + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return cur + d * (1 - Math.exp(-lambda * dt));
}

function seatedEyeHeight(item) {
  const s = Math.min(1.1, Math.max(0.8, item?.scale || 1));
  return (item?.kind === 'sofa' ? 1.02 : 1.2) * s;
}

export default function PlayerRig({
  rt, floor, world, itemsMap, blockers, bounds, inputRef, camMode, arrange, baseY, spawn,
  onStatus, onHint, poseRef, occupiedChairs, onStairs, reducedMotion, walkCmdRef, onArrive,
}) {
  const occupiedRef = useRef(occupiedChairs);
  occupiedRef.current = occupiedChairs;
  const { camera } = useThree();
  const blockersRef = useRef(blockers);
  blockersRef.current = blockers;
  const worldRef = useRef(world);
  worldRef.current = world;
  const itemsRef = useRef(itemsMap);
  itemsRef.current = itemsMap;
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  const hintRef = useRef(onHint);
  hintRef.current = onHint;
  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;
  const arrangeRef = useRef(arrange);
  arrangeRef.current = arrange;
  const camModeRef = useRef(camMode);
  camModeRef.current = camMode;
  const onStairsRef = useRef(onStairs);
  onStairsRef.current = onStairs;
  const walkCmd = useRef({ active: false, path: [], idx: 0 });
  // Callers pass the ref that holds the command; keep a direct handle on the
  // command object itself so `.active` / `.path` are the live values.
  walkCmd.current = walkCmdRef?.current || walkCmd.current;
  const arriveRef = useRef(onArrive);
  arriveRef.current = onArrive;

  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const firstCam = useRef(true);
  const camBlend = useRef(null);
  const look = useRef(new THREE.Vector3());
  const stat = useRef({ t: 0, seated: null, loc: '' });

  // Glide the camera from where it is now to the new framing instead of
  // snapping when the pose, seat or character changes.
  const beginCamBlend = () => {
    if (reducedMotionRef.current) {
      camBlend.current = null;
      firstCam.current = true;
      return;
    }
    camBlend.current = { from: camera.position.clone(), t: 0, dur: 0.36 };
  };

  const pushStatus = (immediate = false) => {
    const r = rt.current;
    const loc = locationFor(worldRef.current, r.x, r.z);
    const seated = Boolean(r.seatedItemId);
    if (!immediate && stat.current.seated === seated && stat.current.loc === loc) return;
    stat.current = { seated, loc, t: performance.now() };
    statusRef.current?.({
      x: r.x, z: r.z, heading: r.heading, floor, seated, loc,
      itemId: r.seatedItemId || null,
    });
  };

  const blockedAt = (x, z, skipItemId = null) => {
    const r = 0.3;
    const b = boundsRef.current;
    if (x - r < b.x0 || x + r > b.x1 || z - r < b.z0 || z + r > b.z1) return true;
    for (const box of blockersRef.current) {
      if (skipItemId && box.itemId === skipItemId) continue;
      if (circleHitsBox(x, z, r, box)) return true;
    }
    if (skipItemId == null) {
      const doors = worldRef.current.doors || [];
      const open = rt.current.doorOpen || [];
      for (let i = 0; i < doors.length; i += 1) {
        if ((open[i] || 0) < 0.55 && circleHitsBox(x, z, r, doorBox(doors[i]))) return true;
      }
    }
    return false;
  };

  const stairsAt = (x, z) => {
    const list = worldRef.current.stairs || [];
    for (const s of list) {
      if (x > s.x - s.w / 2 && x < s.x + s.w / 2 && z > s.z - s.d / 2 && z < s.z + s.d / 2) return s;
    }
    return null;
  };

  const standUpInternal = (silent) => {
    const st = rt.current;
    const item = st.seatedItemId ? itemsRef.current.get(st.seatedItemId) : null;
    st.seatedItemId = null;
    if (item) {
      const p = standFor(item);
      const near = findFreeNear(p.x, p.z, 0.31, blockersRef.current.filter((bx) => bx.itemId !== item.id), boundsRef.current);
      st.x = near.x;
      st.z = near.z;
      st.heading = p.rot;
      st.camYaw = p.rot;
      st.camPitch = 0.2;
    }
    // Make sure we're not overlapping a closed door either; nudge if needed.
    if (item && blockedAt(st.x, st.z)) {
      const b = boundsRef.current;
      const near = findFreeNear(st.x, st.z, 0.31, blockersRef.current, b);
      st.x = near.x;
      st.z = near.z;
    }
    st.moving = false;
    st.running = false;
    st.turnTimer = 0;
    beginCamBlend();
    pushStatus(true);
    if (!silent) hintRef.current?.('Standing');
  };

  const sitOn = (item) => {
    const st = rt.current;
    const p = sitPoint(item);
    st.x = p.x;
    st.z = p.z;
    st.heading = p.rot;
    st.camYaw = p.rot;
    st.camPitch = 0.14;
    st.seatedItemId = item.id;
    st.moving = false;
    st.running = false;
    st.turnTimer = 0;
    beginCamBlend();
    pushStatus(true);
    hintRef.current?.(`Seated · ${item.label}`);
  };

  const doInteract = () => {
    const st = rt.current;
    if (arrangeRef.current) return;
    if (st.seatedItemId) {
      standUpInternal(false);
      return;
    }
    const items = [...itemsRef.current.values()];
    const sit = nearestSittable(items, st.x, st.z, occupiedRef.current);
    if (sit && sit.dist <= 1.95) {
      sitOn(sit.item);
      return;
    }
    const doors = worldRef.current.doors || [];
    let best = null;
    for (const d of doors) {
      const dist = Math.hypot(st.x - d.x, st.z - d.z);
      if (dist < Math.max(1.7, d.w * 0.55) && (!best || dist < best.dist)) best = { d, dist };
    }
    if (best) {
      st.forceDoor = { x: best.d.x, z: best.d.z, until: performance.now() + 2600 };
      hintRef.current?.('Door opened');
      return;
    }
    hintRef.current?.('Move closer to a chair, sofa or door');
  };

  const doSitToggle = () => {
    const st = rt.current;
    if (arrangeRef.current) return;
    if (st.seatedItemId) {
      standUpInternal(false);
      return;
    }
    const items = [...itemsRef.current.values()];
    const sit = nearestSittable(items, st.x, st.z, occupiedRef.current);
    if (sit && sit.dist <= 2.5) {
      sitOn(sit.item);
      return;
    }
    hintRef.current?.('No seat nearby');
  };

  // Reset the pose whenever a new spawn token arrives (switch / lift / floor).
  useEffect(() => {
    const st = rt.current;
    const w = worldRef.current;
    st.x = spawn.x;
    st.z = spawn.z;
    st.floor = floor;
    st.heading = spawn.heading;
    st.camYaw = spawn.heading;
    st.camPitch = 0.2;
    st.moving = false;
    st.running = false;
    st.turnTimer = 0;
    st.seatedItemId = null;
    st.speed = 0;
    st.forceDoor = null;
    st.climbUntil = 0;
    st.doorOpen = new Array(w.doors?.length || 0).fill(0);
    st.seen = st.seen || {};
    const input = inputRef.current;
    if (input?.cmd) st.seen = { sit: input.cmd.sit || 0, interact: input.cmd.interact || 0 };
    beginCamBlend();
    poseRef.current = { x: st.x, z: st.z, floor, heading: st.heading, seatedItemId: null };
    pushStatus(true);
  }, [spawn.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Switching camera views also eases into the new framing.
  const prevCamMode = useRef(camMode);
  useEffect(() => {
    if (prevCamMode.current === camMode) return;
    prevCamMode.current = camMode;
    if (camMode !== 'first') beginCamBlend();
  }, [camMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the open-door array in sync if the world changes size.
  useEffect(() => {
    const st = rt.current;
    const n = world.doors?.length || 0;
    if (!Array.isArray(st.doorOpen) || st.doorOpen.length !== n) st.doorOpen = new Array(n).fill(0);
  }, [world]);

  useFrame((_, delta) => {
    const st = rt.current;
    const w = worldRef.current;
    const input = inputRef.current;
    const dt = Math.min(delta, 0.05);
    const mode = camModeRef.current;
    const now = performance.now();

    // Commands from keyboard / touch buttons.
    if (input?.cmd) {
      st.seen = st.seen || { sit: 0, interact: 0 };
      if (input.cmd.interact !== st.seen.interact) {
        st.seen.interact = input.cmd.interact;
        doInteract();
      }
      if (input.cmd.sit !== st.seen.sit) {
        st.seen.sit = input.cmd.sit;
        doSitToggle();
      }
    }

    // Mouse / touch look deltas queued by the overlay.
    if (input?.look && (input.look.dx || input.look.dy)) {
      st.camYaw -= input.look.dx * 0.0042;
      st.camPitch = Math.max(-0.45, Math.min(0.95, st.camPitch + input.look.dy * 0.0033));
      input.look.dx = 0;
      input.look.dy = 0;
    }

    // Sync seated pose to the (possibly rearranged) seat.
    if (st.seatedItemId) {
      const item = itemsRef.current.get(st.seatedItemId);
      if (!item) {
        st.seatedItemId = null;
        pushStatus(true);
      } else {
        const p = sitPoint(item);
        st.x = p.x;
        st.z = p.z;
        st.heading = p.rot;
        st.moving = false;
        st.running = false;
      }
    }

    // Doors open on approach or interact.
    const doors = w.doors || [];
    for (let i = 0; i < doors.length; i += 1) {
      const d = doors[i];
      const dist = Math.hypot(st.x - d.x, st.z - d.z);
      const near = dist < 2.25 + Math.min(1.2, d.w * 0.25);
      const forced = st.forceDoor && now < st.forceDoor.until
        && Math.hypot(st.x - st.forceDoor.x, st.z - st.forceDoor.z) < 2.8;
      const target = near || forced ? 1 : 0;
      const cur = st.doorOpen?.[i] || 0;
      if (!st.doorOpen || st.doorOpen.length !== doors.length) st.doorOpen = new Array(doors.length).fill(0);
      st.doorOpen[i] = cur + (target - cur) * (1 - Math.exp(-10 * dt));
    }

    // Movement (camera-relative).
    const keys = input?.keys;
    const joy = input?.joy || { x: 0, y: 0 };
    const keyF = keys ? ((keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)) : 0;
    const keyR = keys ? ((keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)) : 0;
    let f = keyF + (joy.y || 0);
    let rr = keyR + (joy.x || 0);
    const mag = Math.hypot(f, rr);
    const climbing = st.climbUntil > now;
    const canMove = !climbing && !arrangeRef.current && !st.seatedItemId && mag > 0.06;

    const F = { x: Math.sin(st.camYaw), z: Math.cos(st.camYaw) };
    const R = { x: -Math.cos(st.camYaw), z: Math.sin(st.camYaw) };

    if (st.turnTimer > 0) st.turnTimer = Math.max(0, st.turnTimer - dt);

    // Any manual input hands control straight back to the player.
    const auto = walkCmd.current;
    const autoOn = Boolean(auto && auto.active);
    if (autoOn && mag > 0.06) {
      auto.active = false;
      arriveRef.current?.('manual');
    }

    if (autoOn && walkCmd.current.active && !climbing && !arrangeRef.current) {
      const cmd = walkCmd.current;
      if (st.seatedItemId) standUpInternal(true);
      const path = cmd.path || [];
      if (!path.length) {
        cmd.active = false;
        st.moving = false;
        st.speed = 0;
        arriveRef.current?.('done');
        return;
      }
      const last = path.length - 1;
      const RAD = 0.2;
      let target = path[Math.min(cmd.idx, last)];
      // Snap forward to the last waypoint we can already stand on, so the route
      // shortens itself as the character moves instead of hugging every corner.
      while (cmd.idx < last) {
        const nxt = path[cmd.idx + 1];
        if (Math.hypot(nxt.x - st.x, nxt.z - st.z) <= Math.hypot(target.x - st.x, target.z - st.z) - 0.02) {
          cmd.idx += 1;
          target = path[cmd.idx];
        } else break;
      }
      // Reached it? Advance (the final point gets a tighter tolerance).
      while (target && Math.hypot(target.x - st.x, target.z - st.z) < (cmd.idx === last ? 0.1 : RAD)) {
        cmd.idx += 1;
        target = path[cmd.idx];
      }
      if (!target) {
        cmd.active = false;
        st.moving = false;
        st.running = false;
        st.speed = 0;
        cmd.progress = 1;
        arriveRef.current?.('done');
      } else {
        const dx = target.x - st.x;
        const dz = target.z - st.z;
        const dist = Math.hypot(dx, dz) || 1;
        const dirX = dx / dist;
        const dirZ = dz / dist;
        const speed = 3.2;
        const targetHeading = Math.atan2(dirX, dirZ);
        st.heading = dampAngle(st.heading, targetHeading, 12, dt);
        // Ease the camera round behind the walker, like manual forward walking.
        if (!reducedMotionRef.current) {
          st.camYaw = dampAngle(st.camYaw, st.heading, 2.4, dt);
        } else {
          st.camYaw = st.heading;
        }
        const step = Math.min(dist, speed * dt);
        const nx = st.x + dirX * step;
        const nz = st.z + dirZ * step;
        let moved = false;
        if (!blockedAt(nx, nz)) {
          st.x = nx;
          st.z = nz;
          moved = true;
        } else if (!blockedAt(nx, st.z)) {
          st.x = nx;
          moved = true;
        } else if (!blockedAt(st.x, nz)) {
          st.z = nz;
          moved = true;
        }
        if (!moved) {
          cmd.stuck = (cmd.stuck || 0) + 1;
          // A single snag on a smoothed corner should not kill the whole walk:
          // step to the next waypoint, and only give up if that keeps failing.
          if (cmd.idx < last) {
            cmd.idx += 1;
          }
          if (cmd.stuck > 6) {
            cmd.active = false;
            st.moving = false;
            st.speed = 0;
            arriveRef.current?.('blocked');
          }
        } else {
          cmd.stuck = 0;
        }
        if (cmd.active) {
          const remaining = Math.hypot(target.x - st.x, target.z - st.z) + step * Math.max(0, last - cmd.idx);
          cmd.progress = Math.max(0, Math.min(1, 1 - remaining / (cmd.total || Math.max(remaining, 0.001))));
          // Live position for the map route preview.
          cmd.pose = { x: st.x, z: st.z, idx: cmd.idx };
        }
        st.moving = true;
        st.running = false;
        st.speed = speed;
      }
    } else if (canMove) {
      const norm = Math.max(1, mag);
      const nf = f / norm;
      const nr = rr / norm;
      let dirX = F.x * nf + R.x * nr;
      let dirZ = F.z * nf + R.z * nr;
      const len = Math.hypot(dirX, dirZ) || 1;
      dirX /= len; dirZ /= len;
      const joyMag = Math.hypot(joy.x || 0, joy.y || 0);
      const isJoyOnly = keyF === 0 && keyR === 0 && joyMag > 0.06;
      const run = Boolean(!isJoyOnly && keys && (keys.has('ShiftLeft') || keys.has('ShiftRight')));
      const analog = isJoyOnly ? Math.min(1, joyMag) : 1;
      const speed = isJoyOnly
        ? 1.95 * Math.max(0.28, analog)
        : (run ? 3.8 : 2.25);
      const targetHeading = Math.atan2(dirX, dirZ);
      const diff = Math.abs(((targetHeading - st.heading + Math.PI) % TAU + TAU) % TAU - Math.PI);
      if (diff > 1.2) st.turnTimer = 0.2;
      st.heading = dampAngle(st.heading, targetHeading, 13, dt);
      const step = speed * dt;
      const nx = st.x + dirX * step;
      if (!blockedAt(nx, st.z)) st.x = nx;
      const nz = st.z + dirZ * step;
      if (!blockedAt(st.x, nz)) st.z = nz;
      st.moving = true;
      st.running = run;
      st.speed = speed;
    } else if (!st.seatedItemId) {
      st.moving = false;
      st.running = false;
      st.speed = 0;
    }

    // Stairwells climb to the neighbouring floor instead of being walked through.
    if (climbing) {
      st.moving = true;
      st.running = false;
      st.speed = 1.6;
    } else if (!arrangeRef.current && !st.seatedItemId && !walkCmdRef.current?.active) {
      const zone = stairsAt(st.x, st.z);
      if (zone) {
        st.climbUntil = now + 900;
        st.moving = true;
        st.running = false;
        onStairsRef.current?.(zone);
      }
    }

    // Seat eye height / camera.
    const seatedItem = st.seatedItemId ? itemsRef.current.get(st.seatedItemId) : null;
    const seatEye = seatedItem ? seatedEyeHeight(seatedItem) : 0;
    const eyeY = baseY + (seatedItem ? seatEye : 1.6);

    if (mode === 'first') {
      camera.position.set(st.x + F.x * 0.08, eyeY, st.z + F.z * 0.08);
      const cp = Math.cos(st.camPitch);
      const sp = Math.sin(st.camPitch);
      look.current.set(camera.position.x + F.x * cp, eyeY - sp, camera.position.z + F.z * cp);
      camera.lookAt(look.current);
      camBlend.current = null;
    } else {
      const follow = mode === 'follow';
      const baseDist = seatedItem ? (follow ? 4.9 : 2.7) : (follow ? 5.5 : 3.1);
      const side = follow ? 0 : (seatedItem ? 0.55 : 0.78);
      const focusY = baseY + (seatedItem
        ? (follow ? seatEye - 0.3 : seatEye + 0.02)
        : (follow ? 1.05 : 1.38));
      const vertBase = follow ? 0.4 : 0.12;
      const focus3 = { x: st.x, y: focusY, z: st.z };
      // Try shorter, higher framings as well as the resting distance: small rooms
      // get a raised close view instead of a camera jammed into the back wall.
      const scales = [1, 0.78, 0.58, 0.42];
      const lifts = [0, 0.42, 0.85, 1.3];
      let safe = null;
      let bestScore = -Infinity;
      let bestGain = 0;
      for (let i = 0; i < scales.length; i += 1) {
        const dist = baseDist * scales[i];
        const horiz = dist * Math.cos(st.camPitch);
        const vert = dist * Math.sin(st.camPitch) + vertBase;
        for (const sd of [side, -side, side * 0.5, -side * 0.5, 0]) {
          const desired = {
            x: st.x - F.x * horiz + R.x * sd,
            y: focusY + vert + lifts[i],
            z: st.z - F.z * horiz + R.z * sd,
          };
          const candidate = cameraSafe(w, focus3, desired);
          const gain = Math.hypot(candidate.x - st.x, candidate.z - st.z);
          const score = gain + lifts[i] * 0.85 + (i === 0 ? 0.02 : 0);
          if (score > bestScore) {
            bestScore = score;
            safe = candidate;
            bestGain = gain;
          }
        }
      }
      if (!safe) {
        safe = {
          x: st.x - F.x * baseDist,
          y: focusY + baseDist * Math.sin(st.camPitch) + vertBase,
          z: st.z - F.z * baseDist,
        };
      }
      const bob = climbing ? Math.sin(now / 110) * 0.05 : 0;
      if (firstCam.current) {
        camera.position.set(safe.x, safe.y, safe.z);
        firstCam.current = false;
        camBlend.current = null;
      } else if (camBlend.current) {
        const b = camBlend.current;
        b.t = Math.min(1, b.t + dt / b.dur);
        const e = 1 - (1 - b.t) ** 3;
        camera.position.set(
          b.from.x + (safe.x - b.from.x) * e,
          b.from.y + (safe.y - b.from.y) * e,
          b.from.z + (safe.z - b.from.z) * e,
        );
        if (b.t >= 1) camBlend.current = null;
      } else {
        const k = 1 - Math.exp(-14 * dt);
        camera.position.x += (safe.x - camera.position.x) * k;
        camera.position.y += (safe.y - camera.position.y) * k;
        camera.position.z += (safe.z - camera.position.z) * k;
      }
      // Never trust the damped position blindly: re-sweep from the character so
      // the camera can never cut a corner or drift inside a wall while easing.
      const checked = cameraSafe(w, focus3, {
        x: camera.position.x,
        y: camera.position.y + bob,
        z: camera.position.z,
      }, 0.18);
      camera.position.set(checked.x, checked.y, checked.z);
      const tight = bestGain < baseDist * 0.62;
      const lookSide = follow ? 0 : side * 0.35;
      look.current.set(
        st.x + R.x * lookSide + F.x * 0.55,
        focusY - (follow ? 0.05 : 0.1),
        st.z + R.z * lookSide + F.z * 0.55,
      );
      camera.lookAt(look.current);
      const targetFov = tight ? 58 : 46;
      const nextFov = camera.fov + (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
      if (Math.abs(nextFov - camera.fov) > 0.01) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
    }

    if (poseRef) poseRef.current = { x: st.x, z: st.z, floor, heading: st.heading, seatedItemId: st.seatedItemId };

    // Throttled HUD status.
    const tNow = now;
    stat.current.t = stat.current.t || 0;
    const seatedNow = Boolean(st.seatedItemId);
    const loc = locationFor(w, st.x, st.z);
    if (seatedNow !== stat.current.seated || loc !== stat.current.loc || tNow - stat.current.t > 320) {
      stat.current = { seated: seatedNow, loc, t: tNow };
      statusRef.current?.({
        x: st.x, z: st.z, heading: st.heading, floor, seated: seatedNow, loc,
        itemId: st.seatedItemId || null,
      });
    }
  });

  return null;
}
