export default {
  server: { host: "127.0.0.1", proxy: { "/api": "http://127.0.0.1:8090" } },
  plugins: [
    {
      name: "sample",
      async buildStart() {
        const { readFile } = await import("node:fs/promises");
        this.emitFile({
          type: "asset",
          fileName: "sample.csv",
          source: await readFile("../sample/enrolments_sample.csv"),
        });
      },
      configureServer(server) {
        server.middlewares.use("/sample.csv", async (_, res) => {
          const { readFile } = await import("node:fs/promises");
          res.end(await readFile("../sample/enrolments_sample.csv"));
        });
      },
    },
  ],
};
