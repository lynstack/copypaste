# @copypaste/tsconfig

The strict TypeScript base every package extends.

> Internal to the CopyPaste monorepo: `private`, not published to npm.

## Usage

```json
{ "extends": "@copypaste/tsconfig/base.json", "include": ["src"] }
```

## Notes

- Code must run in Node as written: no enums, and each relative import names its file
  (`./claims.ts`).
