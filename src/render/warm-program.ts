// Varjostimen kääntäminen taustalla. Selain muistaa valmiin ohjelman lähdekoodin perusteella, joten kun PixiJS myöhemmin
// pyytää samaa ohjelmaa, pääsäie ei enää odota kääntäjää.
import type { GlProgram } from 'pixi.js';

export interface WarmProgram {
  /** Onko käännös valmis. Jos selain ei osaa kertoa sitä, vastaus on heti kyllä. */
  ready(): boolean;
  dispose(): void;
}

export function warmProgram(gl: WebGL2RenderingContext, source: GlProgram): WarmProgram {
  const ext = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
  if (!ext) return { ready: () => true, dispose: () => undefined };
  const program = gl.createProgram()!;
  for (const [type, text] of [[gl.VERTEX_SHADER, source.vertex], [gl.FRAGMENT_SHADER, source.fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, text!);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // poistuu ohjelman mukana
  }
  gl.linkProgram(program);
  let done = false;
  return {
    // Vain tämä kysely ei odota kääntäjää.
    ready: () => (done ||= gl.isContextLost() || gl.getProgramParameter(program, ext.COMPLETION_STATUS_KHR) === true),
    dispose: () => gl.deleteProgram(program),
  };
}
