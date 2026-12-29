import { useContext } from "react";
import PermissionContext from "./permissionContext";

export const usePermissions = () => useContext(PermissionContext);
