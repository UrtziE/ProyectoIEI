import 'dotenv/config';

interface Config {
    port: number;
    db: {
        uri: string;
    };
    api: {
        baseUrl: string;
    };
}

const port = Number(process.env.PORT) || 3000;

const config: Config = {
    port,
    db: {
        uri: process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/proyecto_iei'
    },
    api: {
        baseUrl: process.env.API_BASE_URL || `http://localhost:${port}`
    }
};

export default config;