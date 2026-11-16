// No worker threads or development logging transport in the small-memory build.
const log = (level: string) => (...args: unknown[]) => {
  console.log(JSON.stringify({ level, time: new Date().toISOString(), message: args }));
};
export const logger = { info: log("info"), warn: log("warn"), error: log("error") };
