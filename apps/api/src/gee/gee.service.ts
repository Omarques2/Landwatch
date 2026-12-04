import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { assertGeeDates } from './gee-dates';

type GeeImageResult = {
  downloadUrl: string;
  previewUrl: string;
  previewDimensions: number;
  imageCount: number;
  format: string;
  script: string;
  sourceRevision: string;
  acquisitionDates?: string[];
  sensors?: string[];
  validPixelPercent?: number;
  resolutionMeters?: number;
};
type GeeBackendResult = {
  areaM2: number;
  beforeCount: number;
  afterCount: number;
  previewUrl: string;
  basePreviewUrl: string;
  beforePreviewUrl: string;
  previewDimensions: number;
  periods: {
    beforeStartDate: string;
    beforeEndDate: string;
    startDate: string;
    endDate: string;
  };
  script: string;
  sourceRevision: string;
};
export type GeeProgress = {
  stage: string;
  message: string;
  beforeCount?: number;
  afterCount?: number;
  imageCount?: number;
};

@Injectable()
export class GeeService {
  async run(
    geometry: Record<string, unknown>,
    input: {
      startDate: string;
      endDate: string;
      operation: 'image' | 'landsat' | 'deforestation';
    },
    onProgress?: (progress: GeeProgress) => void,
    signal?: AbortSignal,
  ): Promise<GeeImageResult | GeeBackendResult> {
    const periods = assertGeeDates(input);

    const payload = JSON.stringify({
      geometry,
      ...periods,
    });

    return new Promise((resolve, reject) => {
      const landsat = input.operation === 'landsat';
      const script = join(
        __dirname,
        '..',
        '..',
        'gee',
        landsat ? 'landsat.py' : 'run_image.cjs',
      );
      const child = spawn(landsat ? 'python3' : process.execPath, [script], {
        env: process.env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      // Public raster reads must not leave a worker running indefinitely.
      let timedOut = false;
      const timeout = landsat
        ? setTimeout(() => {
            timedOut = true;
            child.kill('SIGKILL');
          }, 10 * 60_000)
        : undefined;
      const abort = () => child.kill();
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) child.kill();
      let stdout = '';
      let stderr = '';
      let stderrBuffer = '';
      const consumeLine = (line: string) => {
        if (line.startsWith('#GEE_PROGRESS ')) {
          try {
            onProgress?.(JSON.parse(line.slice(14)) as GeeProgress);
          } catch {
            /* Ignore malformed progress without hiding runner errors. */
          }
        } else {
          stderr += line + '\n';
        }
      };
      child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on('data', (chunk: Buffer) => {
        stderrBuffer += chunk.toString();
        const lines = stderrBuffer.split('\n');
        stderrBuffer = lines.pop() ?? '';
        lines.forEach(consumeLine);
      });
      child.stdin.on('error', () => undefined);
      child.on('error', (error) => {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
        reject(
          new InternalServerErrorException({
            code: landsat
              ? 'LANDSAT_CONNECTOR_UNAVAILABLE'
              : 'GEE_CONNECTOR_UNAVAILABLE',
            message: error.message,
          }),
        );
      });
      child.on('close', (code) => {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
        if (stderrBuffer) consumeLine(stderrBuffer);
        if (code === 0) {
          try {
            resolve(JSON.parse(stdout) as GeeImageResult | GeeBackendResult);
          } catch {
            reject(
              new InternalServerErrorException({
                code: landsat
                  ? 'LANDSAT_INVALID_RESPONSE'
                  : 'GEE_INVALID_RESPONSE',
                message: `O conector ${landsat ? 'Landsat' : 'Earth Engine'} retornou uma resposta inválida.`,
              }),
            );
          }
          return;
        }
        reject(
          new InternalServerErrorException({
            code: landsat ? 'LANDSAT_ANALYSIS_FAILED' : 'GEE_ANALYSIS_FAILED',
            message: timedOut
              ? 'A consulta Landsat excedeu 10 minutos. Tente outro mês ou uma área menor.'
              : stderr.trim() ||
                `Falha ao executar a análise ${landsat ? 'Landsat' : 'no Earth Engine'}.`,
          }),
        );
      });
      child.stdin.end(payload);
    });
  }
}
