declare module "wndb-with-exceptions" {
    const wordnet: {
        version: string;
        path: string;
        files: string[];
    };

    export = wordnet;
}
