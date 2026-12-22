export class Sequencer {
  constructor(onStep) {
    this.onStep = onStep;
    this.steps = Array.from({ length: 16 }, (_, i) => ({
      note: 48 + [0, 3, 7, 10, 12, 15, 19, 22][i % 8],
      gate: 70,
      velocity: 90,
      skip: false
    }));
    this.running = false;
    this.current = 0;
    this.direction = "forward";
    this.pendulum = 1;
    this.timer = null;
  }

  start(bpm = 120) {
    this.stop();
    this.running = true;
    this.schedule(bpm);
  }

  stop() {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  reset() {
    this.current = 0;
    this.pendulum = 1;
  }

  schedule(bpm) {
    const tick = () => {
      if (!this.running) return;
      let step = this.current;
      if (this.direction === "reverse") step = (this.current - 1 + 16) % 16;
      if (this.direction === "pendulum") {
        if (this.pendulum > 0 && this.current >= 15) this.pendulum = -1;
        if (this.pendulum < 0 && this.current <= 0) this.pendulum = 1;
        step = this.current;
        this.current = (this.current + this.pendulum + 16) % 16;
      } else if (this.direction === "random") {
        step = Math.floor(Math.random() * 16);
        this.current = step;
      } else {
        step = this.current;
        this.current = (this.current + (this.direction === "reverse" ? -1 : 1) + 16) % 16;
      }
      if (!this.steps[step].skip) this.onStep(step, this.steps[step]);
    };
    tick();
    this.timer = setInterval(tick, 60000 / bpm / 4);
  }

  setDirection(direction) {
    this.direction = direction;
  }
}
