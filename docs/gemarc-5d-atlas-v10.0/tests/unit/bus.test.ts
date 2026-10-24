/**
 * bus.test.ts — 维度脊柱 (Spine / 1D→2D→3D→4D→5D 唯一连接点) 单元测试 (vitest)
 *
 * 覆盖 spec `canonical_engineering_model.dimension_spine` 要求的行为:
 *   - subscribe: 注册即收到当前 state (立即回调语义), 退订后不再收到
 *   - setPrompt: 作用域变成 Set, title 缺省为 null
 *   - publishTrace / publishBranch: playhead 归零 + states 为该时刻快照
 *   - seek / seekBranch / step / stepBranch: 越界钳位
 *   - play / pause / reset: 播放是 Event Trace 的**重放**, 不是由 FPS 决定业务结果
 *
 * ⚠ bus 是模块级单例 —— 每个用例用 `vi.resetModules()` + 动态 import 拿一份全新实例,
 *   用例之间绝对隔离 (不用 reset() 冒充隔离: reset 只做 pause + seek(0),
 *   promptId / branchTraceId 等字段并不会被清空)。
 */

import { describe, it, expect, vi } from 'vitest';
import type { SimulationEvent } from '../../src/core/types';

type Spine = typeof import('../../src/core/bus')['bus'];

/** 每次都拿一个全新的 bus 实例 (模块单例 → resetModules → 动态 import) */
async function freshBus(): Promise<Spine> {
  vi.resetModules();
  const mod = await import('../../src/core/bus');
  return mod.bus;
}

/** 事件序列必须按 sequence 递增构造 —— statesAt 遇到 sequence > idx 就 break */
const mkEvent = (sequence: number, over: Partial<SimulationEvent> = {}): SimulationEvent => ({
  eventId: `EV-${String(sequence).padStart(5, '0')}`,
  caseId: 'CASE-B',
  logicalTime: sequence,
  sequence,
  sourceNodeId: null,
  targetNodeId: null,
  edgeId: null,
  previousState: null,
  nextState: null,
  ruleId: null,
  evidenceIds: [],
  ...over,
});

/**
 * 4 条事件:
 *   seq0 → n1 Running / n2 Running
 *   seq1 → n2 Completed / n3 Completed
 *   seq2 → 只有 sourceNodeId, nextState 为 null → 不进状态表
 *   seq3 → n3 Failed
 */
const mkEvents = (): SimulationEvent[] => [
  mkEvent(0, { sourceNodeId: 'n1', targetNodeId: 'n2', previousState: 'Idle', nextState: 'Running' }),
  mkEvent(1, { sourceNodeId: 'n2', targetNodeId: 'n3', previousState: 'Running', nextState: 'Completed' }),
  mkEvent(2, { sourceNodeId: 'n4', previousState: 'Idle', nextState: null }),
  mkEvent(3, { sourceNodeId: 'n3', previousState: 'Running', nextState: 'Failed' }),
];

const publishTrace = (bus: Spine) => bus.publishTrace({
  traceId: 'TR-B', caseId: 'CASE-B', caseTitle: 'bus-case',
  events: mkEvents(), finalStates: { n1: 'Failed', n2: 'Completed', n3: 'Failed' },
});

/* ── 订阅 ───────────────────────────────────────────────────────── */

describe('订阅 (subscribe / unsubscribe)', () => {
  it('注册即回调一次当前 state (立即语义)', async () => {
    const bus = await freshBus();
    const seen: unknown[] = [];
    bus.subscribe((s) => { seen.push(s); });
    expect(seen.length).toBe(1);
    expect(seen[0]).toEqual(bus.snapshot);
  });

  it('状态变更会推给所有订阅者', async () => {
    const bus = await freshBus();
    let a = 0; let b = 0;
    bus.subscribe(() => { a += 1; });
    bus.subscribe(() => { b += 1; });
    expect(a).toBe(1); expect(b).toBe(1);
    bus.setSpeed(2);
    expect(a).toBe(2); expect(b).toBe(2);
  });

  it('退订后不再收到任何回调', async () => {
    const bus = await freshBus();
    const seen: unknown[] = [];
    const unsubscribe = bus.subscribe(() => { seen.push(1); });
    bus.setSpeed(2);
    expect(seen.length).toBe(2);
    unsubscribe();
    bus.setSpeed(3);
    expect(seen.length).toBe(2);
  });
});

/* ── 1D → 2D ───────────────────────────────────────────────────── */

describe('1D → 2D (setPrompt)', () => {
  it('作用域变成 Set, title 缺省为 null', async () => {
    const bus = await freshBus();
    bus.setPrompt({ id: 'P-1', nodeIds: ['n1', 'n2'], edgeIds: ['e1'] });
    const s = bus.snapshot;
    expect(s.promptId).toBe('P-1');
    expect(s.promptTitle).toBeNull();
    expect(s.promptScopeNodeIds).toBeInstanceOf(Set);
    expect(s.promptScopeEdgeIds).toBeInstanceOf(Set);
    expect([...s.promptScopeNodeIds]).toEqual(['n1', 'n2']);
    expect([...s.promptScopeEdgeIds]).toEqual(['e1']);
  });

  it('title 显式传入时保留; 没给 nodeIds / edgeIds 时是空 Set', async () => {
    const bus = await freshBus();
    bus.setPrompt({ id: 'P-2', title: '设计目标' });
    expect(bus.snapshot.promptTitle).toBe('设计目标');
    expect(bus.snapshot.promptScopeNodeIds.size).toBe(0);
    expect(bus.snapshot.promptScopeEdgeIds.size).toBe(0);
  });

  it('title 显式传 null 时仍为 null', async () => {
    const bus = await freshBus();
    bus.setPrompt({ id: 'P-3', title: null });
    expect(bus.snapshot.promptTitle).toBeNull();
  });
});

/* ── 2D → 3D / 3D → 4D ─────────────────────────────────────────── */

describe('2D → 3D → 4D (选择 / 分组 / 焦点 / 楼层 / 房间)', () => {
  it('setSelection2d 写入 2D 选择', async () => {
    const bus = await freshBus();
    bus.setSelection2d({ kind: 'node', id: 'n1', origin: '2D' });
    expect(bus.snapshot.selection2d.kind).toBe('node');
    expect(bus.snapshot.selection2d.id).toBe('n1');
    expect(bus.snapshot.selection2d.origin).toBe('2D');
  });

  it('setGroup2d 写入 2D 分组', async () => {
    const bus = await freshBus();
    bus.setGroup2d('Core');
    expect(bus.snapshot.group2d).toBe('Core');
    bus.setGroup2d(null);
    expect(bus.snapshot.group2d).toBeNull();
  });

  it('setFocus3d 写入 3D 焦点集合', async () => {
    const bus = await freshBus();
    bus.setFocus3d(new Set(['n1', 'n2']));
    expect([...(bus.snapshot.focus3d ?? [])]).toEqual(['n1', 'n2']);
    bus.setFocus3d(null);
    expect(bus.snapshot.focus3d).toBeNull();
  });

  it('setActiveFloor / setActiveRoom 写入空间投影状态', async () => {
    const bus = await freshBus();
    bus.setActiveFloor('cFloor');
    bus.setActiveRoom('cRoomA');
    expect(bus.snapshot.activeFloorId).toBe('cFloor');
    expect(bus.snapshot.activeRoomId).toBe('cRoomA');
    bus.setActiveFloor(null);
    bus.setActiveRoom(null);
    expect(bus.snapshot.activeFloorId).toBeNull();
    expect(bus.snapshot.activeRoomId).toBeNull();
  });
});

/* ── 4D → 5D Trace ──────────────────────────────────────────────── */

describe('4D → 5D Trace (publishTrace / publishBranch)', () => {
  it('publishTrace: playhead 归零, states 是 playhead 时刻的快照 (不是 finalStates)', async () => {
    const bus = await freshBus();
    publishTrace(bus);
    const s = bus.snapshot;
    expect(s.traceId).toBe('TR-B');
    expect(s.caseId).toBe('CASE-B');
    expect(s.caseTitle).toBe('bus-case');
    expect(s.events.length).toBe(4);
    expect(s.playhead).toBe(0);
    expect(s.states).toEqual({ n1: 'Running', n2: 'Running' });
  });

  it('publishBranch: 写入分支 trace, branchPlayhead 归零', async () => {
    const bus = await freshBus();
    bus.publishBranch({ traceId: 'TR-BR', events: mkEvents(), finalStates: { n1: 'Failed' } });
    const s = bus.snapshot;
    expect(s.branchTraceId).toBe('TR-BR');
    expect(s.branchEvents.length).toBe(4);
    expect(s.branchPlayhead).toBe(0);
    expect(s.branchStates).toEqual({ n1: 'Running', n2: 'Running' });
  });

  it('publishBranch(null): 清空分支 trace / events / states', async () => {
    const bus = await freshBus();
    bus.publishBranch({ traceId: 'TR-BR', events: mkEvents(), finalStates: {} });
    bus.publishBranch(null);
    const s = bus.snapshot;
    expect(s.branchTraceId).toBeNull();
    expect(s.branchEvents).toEqual([]);
    expect(s.branchStates).toEqual({});
    expect(s.branchPlayhead).toBe(0);
  });

  it('setCausalMode: 因果叠加 / 分屏模式可切换', async () => {
    const bus = await freshBus();
    bus.setCausalMode('overlay');
    expect(bus.snapshot.causalMode).toBe('overlay');
    bus.setCausalMode('split');
    expect(bus.snapshot.causalMode).toBe('split');
    bus.setCausalMode('none');
    expect(bus.snapshot.causalMode).toBe('none');
  });
});

/* ── 播放头与步进 ───────────────────────────────────────────────── */

describe('播放头 (seek / seekBranch / step / stepBranch)', () => {
  it('seek: 负数钳到 0, 超出范围钳到末尾', async () => {
    const bus = await freshBus();
    publishTrace(bus);
    bus.seek(-5);
    expect(bus.snapshot.playhead).toBe(0);
    bus.seek(999);
    expect(bus.snapshot.playhead).toBe(3);
  });

  it('seek: states 同步为该时刻的状态快照', async () => {
    const bus = await freshBus();
    publishTrace(bus);
    bus.seek(1);
    expect(bus.snapshot.playhead).toBe(1);
    expect(bus.snapshot.states).toEqual({ n1: 'Running', n2: 'Completed', n3: 'Completed' });
    bus.seek(3);
    expect(bus.snapshot.states).toEqual({ n1: 'Running', n2: 'Completed', n3: 'Failed' });
  });

  it('seekBranch: 负数钳到 0, 超出范围钳到末尾', async () => {
    const bus = await freshBus();
    bus.publishBranch({ traceId: 'TR-BR', events: mkEvents(), finalStates: {} });
    bus.seekBranch(-5);
    expect(bus.snapshot.branchPlayhead).toBe(0);
    bus.seekBranch(999);
    expect(bus.snapshot.branchPlayhead).toBe(3);
  });

  it('step: 前进 / 后退都按播放头相对移动', async () => {
    const bus = await freshBus();
    publishTrace(bus);
    bus.step(1);
    expect(bus.snapshot.playhead).toBe(1);
    bus.step(-1);
    expect(bus.snapshot.playhead).toBe(0);
    bus.step(-1);
    expect(bus.snapshot.playhead).toBe(0);
    bus.step(999);
    expect(bus.snapshot.playhead).toBe(3);
  });

  it('stepBranch: 分支播放头独立步进', async () => {
    const bus = await freshBus();
    bus.publishBranch({ traceId: 'TR-BR', events: mkEvents(), finalStates: {} });
    bus.stepBranch(1);
    expect(bus.snapshot.branchPlayhead).toBe(1);
    expect(bus.snapshot.branchStates).toEqual({ n1: 'Running', n2: 'Completed', n3: 'Completed' });
    bus.stepBranch(-1);
    expect(bus.snapshot.branchPlayhead).toBe(0);
    bus.stepBranch(999);
    expect(bus.snapshot.branchPlayhead).toBe(3);
  });

  it('setSpeed: 播放速度可调', async () => {
    const bus = await freshBus();
    bus.setSpeed(2.5);
    expect(bus.snapshot.speed).toBe(2.5);
  });
});

/* ── 播放控制 ───────────────────────────────────────────────────── */

describe('播放控制 (play / pause / stop / reset)', () => {
  it('play: 没有事件时直接返回, 不进入播放态', async () => {
    const bus = await freshBus();
    bus.play();
    expect(bus.snapshot.playing).toBe(false);
    expect(bus.snapshot.playhead).toBe(0);
  });

  it('play: 按事件重放推进 playhead, 到末尾自动暂停', async () => {
    const bus = await freshBus();
    publishTrace(bus);
    vi.useFakeTimers();
    try {
      bus.play();
      expect(bus.snapshot.playing).toBe(true);
      expect(bus.snapshot.playhead).toBe(1);
      vi.advanceTimersByTime(220);
      expect(bus.snapshot.playhead).toBe(2);
      vi.advanceTimersByTime(220);
      expect(bus.snapshot.playhead).toBe(3);
      expect(bus.snapshot.playing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('play: 已在末尾时先回到起点再重放', async () => {
    const bus = await freshBus();
    publishTrace(bus);
    bus.seek(3);
    vi.useFakeTimers();
    try {
      bus.play();
      expect(bus.snapshot.playhead).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('play: 高速播放按 16ms 下限推进', async () => {
    const bus = await freshBus();
    publishTrace(bus);
    bus.setSpeed(100);
    vi.useFakeTimers();
    try {
      bus.play();
      expect(bus.snapshot.playhead).toBe(1);
      vi.advanceTimersByTime(16);
      expect(bus.snapshot.playhead).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('play: 速度下限时按 2200ms 间隔推进 (speed=0 不除零)', async () => {
    const bus = await freshBus();
    publishTrace(bus);
    bus.setSpeed(0);
    vi.useFakeTimers();
    try {
      bus.play();
      expect(bus.snapshot.playhead).toBe(1);
      vi.advanceTimersByTime(2199);
      expect(bus.snapshot.playhead).toBe(1);
      vi.advanceTimersByTime(1);
      expect(bus.snapshot.playhead).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('pause: 停止重放并退出播放态', async () => {
    const bus = await freshBus();
    publishTrace(bus);
    vi.useFakeTimers();
    try {
      bus.play();
      expect(bus.snapshot.playing).toBe(true);
      bus.pause();
      expect(bus.snapshot.playing).toBe(false);
      const held = bus.snapshot.playhead;
      vi.advanceTimersByTime(1000);
      expect(bus.snapshot.playhead).toBe(held);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stop: 没有定时器时是安全的空操作', async () => {
    const bus = await freshBus();
    expect(() => bus.stop()).not.toThrow();
  });

  it('reset: 回到起点并停止播放', async () => {
    const bus = await freshBus();
    publishTrace(bus);
    bus.seek(3);
    bus.reset();
    expect(bus.snapshot.playhead).toBe(0);
    expect(bus.snapshot.playing).toBe(false);
    expect(bus.snapshot.states).toEqual({ n1: 'Running', n2: 'Running' });
  });
});

/* ── 2D 演示导览 ────────────────────────────────────────────────── */

describe('2D 演示导览 (setDemoTour)', () => {
  it('导览步号与激活状态可写', async () => {
    const bus = await freshBus();
    bus.setDemoTour(3, true);
    expect(bus.snapshot.demoTourStep).toBe(3);
    expect(bus.snapshot.demoTourActive).toBe(true);
    bus.setDemoTour(0, false);
    expect(bus.snapshot.demoTourStep).toBe(0);
    expect(bus.snapshot.demoTourActive).toBe(false);
  });
});
