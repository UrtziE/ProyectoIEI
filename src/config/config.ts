import 'dotenv/config';

interface Config {
    port: number;
    db: {
        uri: string;
    };
    api: {
        baseUrl: string;
    };
    googleMapsApiKey: string;
}

const port = Number(process.env.PORT) || 3000;

const config: Config = {
    port,
    db: {
        uri: process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/proyecto_iei'
    },
    api: {
        baseUrl: process.env.API_BASE_URL || `http://localhost:${port}`
    },
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || ''
};

export default config;