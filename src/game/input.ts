export interface InputFrame {
  moveX: number; // -1 (left) to +1 (right)
  moveZ: number; // -1 (brake/back) to +1 (surge forward)
  jumpHeld: boolean;
  jumpBuffered: boolean;
  dashBuffered: boolean;
  slashBuffered: boolean;
  overdriveBuffered: boolean;
}

export class UnifiedInput {
  private keys = new Set<string>();
  private jumpBufferTimer = 0;
  private dashBufferTimer = 0;
  private slashBufferTimer = 0;
  private overdriveBufferTimer = 0;

  private touchX = 0;
  private touchZ = 0;
  private touchJumpHeld = false;
  private stickActiveId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;

  private prevGamepadButtons: boolean[] = [];

  public onPauseToggle: (() => void) | null = null;
  public onDraftPick: ((idx: number) => void) | null = null;
  public onRetry: (() => void) | null = null;
  public onMuteToggle: (() => void) | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.bindKeyboard();
    this.bindMouse();
    this.bindTouchUI();
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      const firstPress = !this.keys.has(code);
      this.keys.add(code);

      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        e.preventDefault();
      }

      if (!firstPress) return;

      if (code === 'Space') this.jumpBufferTimer = 0.14;
      if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyK') {
        this.dashBufferTimer = 0.14;
      }
      if (code === 'KeyJ' || code === 'KeyF') {
        this.slashBufferTimer = 0.16;
      }
      if (code === 'KeyE' || code === 'KeyQ') {
        this.overdriveBufferTimer = 0.18;
      }
      if (code === 'Escape' || code === 'KeyP') {
        this.onPauseToggle?.();
      }
      if (code === 'Digit1' || code === 'Numpad1') this.onDraftPick?.(0);
      if (code === 'Digit2' || code === 'Numpad2') this.onDraftPick?.(1);
      if (code === 'Digit3' || code === 'Numpad3') this.onDraftPick?.(2);
      if (code === 'KeyR') this.onRetry?.();
      if (code === 'KeyM') this.onMuteToggle?.();
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.touchJumpHeld = false;
      this.touchX = 0;
      this.touchZ = 0;
    });
  }

  private bindMouse(): void {
    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) {
        this.slashBufferTimer = 0.16;
      } else if (e.button === 2) {
        this.dashBufferTimer = 0.14;
      }
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private bindTouchUI(): void {
    const stickZone = document.getElementById('touch-stick-zone');
    const stickKnob = document.getElementById('touch-stick-knob');
    const btnJump = document.getElementById('touch-btn-jump');
    const btnDash = document.getElementById('touch-btn-dash');
    const btnStrike = document.getElementById('touch-btn-strike');
    const btnOd = document.getElementById('touch-btn-od');

    if (stickZone && stickKnob) {
      const maxRadius = 42;
      stickZone.addEventListener('pointerdown', (e) => {
        if (this.stickActiveId !== null) return;
        this.stickActiveId = e.pointerId;
        stickZone.setPointerCapture(e.pointerId);
        const rect = stickZone.getBoundingClientRect();
        this.stickOriginX = rect.left + rect.width / 2;
        this.stickOriginY = rect.top + rect.height / 2;
        this.updateStick(e.clientX, e.clientY, maxRadius, stickKnob);
      });
      stickZone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this.stickActiveId) return;
        this.updateStick(e.clientX, e.clientY, maxRadius, stickKnob);
      });
      const resetStick = (e: PointerEvent) => {
        if (e.pointerId !== this.stickActiveId) return;
        this.stickActiveId = null;
        this.touchX = 0;
        this.touchZ = 0;
        stickKnob.style.transform = 'translate(0px, 0px)';
      };
      stickZone.addEventListener('pointerup', resetStick);
      stickZone.addEventListener('pointercancel', resetStick);
    }

    if (btnJump) {
      btnJump.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.touchJumpHeld = true;
        this.jumpBufferTimer = 0.14;
      });
      const release = () => {
        this.touchJumpHeld = false;
      };
      btnJump.addEventListener('pointerup', release);
      btnJump.addEventListener('pointercancel', release);
    }

    btnDash?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.dashBufferTimer = 0.14;
    });

    btnStrike?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.slashBufferTimer = 0.16;
    });

    btnOd?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.overdriveBufferTimer = 0.18;
    });
  }

  private updateStick(
    cx: number,
    cy: number,
    maxRadius: number,
    knob: HTMLElement
  ): void {
    const dx = cx - this.stickOriginX;
    const dy = cy - this.stickOriginY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxRadius);
    const angle = Math.atan2(dy, dx);
    const nx = Math.cos(angle) * clamped;
    const ny = Math.sin(angle) * clamped;
    knob.style.transform = `translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px)`;
    this.touchX = Math.max(-1, Math.min(1, nx / maxRadius));
    this.touchZ = Math.max(-1, Math.min(1, -ny / maxRadius));
  }

  public tick(dt: number, invertedControls = false): InputFrame {
    this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    this.dashBufferTimer = Math.max(0, this.dashBufferTimer - dt);
    this.slashBufferTimer = Math.max(0, this.slashBufferTimer - dt);
    this.overdriveBufferTimer = Math.max(0, this.overdriveBufferTimer - dt);

    let kbX = 0;
    let kbZ = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kbX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kbX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) kbZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) kbZ -= 1;

    // Poll Gamepad if connected
    let gpX = 0;
    let gpZ = 0;
    let gpJumpHeld = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[0];
    if (pad) {
      if (Math.abs(pad.axes[0] ?? 0) > 0.16) gpX = pad.axes[0];
      if (Math.abs(pad.axes[1] ?? 0) > 0.16) gpZ = -pad.axes[1];
      const b0 = !!pad.buttons[0]?.pressed; // A / Cross -> Jump
      const b1 = !!pad.buttons[1]?.pressed || !!pad.buttons[5]?.pressed; // B/RB -> Dash
      const b2 = !!pad.buttons[2]?.pressed || !!pad.buttons[7]?.pressed; // X/RT -> Slash
      const b3 = !!pad.buttons[3]?.pressed; // Y -> Overdrive
      gpJumpHeld = b0;

      if (b0 && !this.prevGamepadButtons[0]) this.jumpBufferTimer = 0.14;
      if (b1 && !this.prevGamepadButtons[1]) this.dashBufferTimer = 0.14;
      if (b2 && !this.prevGamepadButtons[2]) this.slashBufferTimer = 0.16;
      if (b3 && !this.prevGamepadButtons[3]) this.overdriveBufferTimer = 0.18;
      this.prevGamepadButtons = [b0, b1, b2, b3];
    }

    let moveX = Math.max(-1, Math.min(1, kbX + this.touchX + gpX));
    const moveZ = Math.max(-1, Math.min(1, kbZ + this.touchZ + gpZ));
    if (invertedControls) moveX = -moveX;

    return {
      moveX,
      moveZ,
      jumpHeld: this.keys.has('Space') || this.touchJumpHeld || gpJumpHeld,
      jumpBuffered: this.jumpBufferTimer > 0,
      dashBuffered: this.dashBufferTimer > 0,
      slashBuffered: this.slashBufferTimer > 0,
      overdriveBuffered: this.overdriveBufferTimer > 0,
    };
  }

  public consumeJump(): void {
    this.jumpBufferTimer = 0;
  }

  public consumeDash(): void {
    this.dashBufferTimer = 0;
  }

  public consumeSlash(): void {
    this.slashBufferTimer = 0;
  }

  public consumeOverdrive(): void {
    this.overdriveBufferTimer = 0;
  }
}
