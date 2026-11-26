import { createNextApi } from "@lynstack/copypaste/next/api";
import { configuredConfig } from "@/server/configured-config";

const handleApi = createNextApi(configuredConfig);

export {
  handleApi as GET,
  handleApi as HEAD,
  handleApi as OPTIONS,
  handleApi as PUT,
  handleApi as POST,
  handleApi as PATCH,
  handleApi as DELETE,
};
