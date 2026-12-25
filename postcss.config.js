export default {
  plugins: {
    "postcss-nested": {},
    "postcss-preset-env": {
      features: {
        "custom-properties": false,
        "nesting-rules": false,
      },
      autoprefixer: {
        flexbox: "no-2009",
      },
    },
  },
};
