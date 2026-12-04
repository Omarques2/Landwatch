import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { GeeService } from './gee.service';

jest.mock('node:child_process', () => ({ spawn: jest.fn() }));

function worker() {
  return Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    stdin: Object.assign(new EventEmitter(), { end: jest.fn() }),
    kill: jest.fn(),
  });
}

describe('Landsat runner', () => {
  const input = {
    operation: 'landsat' as const,
    startDate: '2010-07-01',
    endDate: '2010-08-01',
  };
  const geometry = { type: 'Polygon', coordinates: [] };
  beforeEach(() => jest.clearAllMocks());

  it('dispatches to Python and preserves progress, dates and result', async () => {
    const child = worker();
    jest.mocked(spawn).mockReturnValue(child as any);
    const progress = jest.fn();
    const promise = new GeeService().run(geometry, input, progress);
    expect(spawn).toHaveBeenCalledWith(
      'python3',
      [expect.stringMatching(/gee\/landsat\.py$/)],
      expect.anything(),
    );
    expect(JSON.parse(child.stdin.end.mock.calls[0][0])).toEqual({
      geometry,
      ...input,
    });
    child.stderr.emit(
      'data',
      Buffer.from('#GEE_PROGRESS {"stage":"searching","message":"IN'),
    );
    child.stderr.emit('data', Buffer.from('PE"}\n'));
    const result = {
      script: 'Landsat',
      imageCount: 2,
      acquisitionDates: ['2010-07-15', '2010-07-31'],
    };
    child.stdout.emit('data', Buffer.from(JSON.stringify(result)));
    child.emit('close', 0);
    await expect(promise).resolves.toEqual(result);
    expect(progress).toHaveBeenCalledWith({
      stage: 'searching',
      message: 'INPE',
    });
  });

  it('reports no-data errors without swallowing them into progress', async () => {
    const child = worker();
    jest.mocked(spawn).mockReturnValue(child as any);
    const promise = new GeeService().run(geometry, input);
    child.stderr.emit(
      'data',
      Buffer.from('Nenhum pixel válido na fazenda neste mês.'),
    );
    child.emit('close', 1);
    await expect(promise).rejects.toMatchObject({
      response: {
        code: 'LANDSAT_ANALYSIS_FAILED',
        message: 'Nenhum pixel válido na fazenda neste mês.',
      },
    });
  });

  it('kills the worker when the stream is cancelled', async () => {
    const child = worker();
    jest.mocked(spawn).mockReturnValue(child as any);
    const cancellation = new AbortController();
    const promise = new GeeService().run(
      geometry,
      input,
      undefined,
      cancellation.signal,
    );
    cancellation.abort();
    expect(child.kill).toHaveBeenCalled();
    child.emit('close', 1);
    await expect(promise).rejects.toThrow();
  });

  it('bounds the processing time', async () => {
    jest.useFakeTimers();
    try {
      const child = worker();
      jest.mocked(spawn).mockReturnValue(child as any);
      const promise = new GeeService().run(geometry, input);
      jest.advanceTimersByTime(10 * 60_000);
      expect(child.kill).toHaveBeenCalledWith('SIGKILL');
      child.emit('close', 1);
      await expect(promise).rejects.toThrow('excedeu 10 minutos');
    } finally {
      jest.useRealTimers();
    }
  });
});
