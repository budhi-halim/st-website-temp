import {installBakedSurfaces} from "./material-surfaces.js";
import {createGlassReadability} from "./glass-readability.js?v=nav20261216a";
export function initToolkit({getPhase=()=>"day",getMotion=()=>true}={}) {
  const materials=installBakedSurfaces();
  const hosts=new Map();
  let design=document.documentElement.dataset.design||"natural";
  let disposed=false;
  const reflection=createGlassReadability({enabled:design==="glass",motion:getMotion()});
  function refresh(){
    if(disposed)return;
    for(const [host,optic] of hosts){
      if(design!=="glass"||!host.isConnected){optic.remove();delete host.dataset.glassState;hosts.delete(host)}
    }
    if(design==="glass")for(const host of document.querySelectorAll("[data-glass-host]")){
      if(hosts.has(host))continue;
      const optic=document.createElement("span");
      optic.className="glass-optic";
      optic.setAttribute("aria-hidden","true");
      const rim=document.createElement("span");
      rim.className="glass-rim";
      optic.append(rim);
      host.prepend(optic);
      host.dataset.glassState="ready";
      hosts.set(host,optic);
    }
    reflection.refresh();
  }
  refresh();
  return {
    ...materials,ready:Promise.resolve(true),
    warmVisibleGlass:()=>Promise.resolve(!disposed),
    prepareVisibleEffects:({signal}={})=>Promise.resolve(!disposed&&!signal?.aborted),
    requiresReload:()=>false,
    setDesign(value){if(disposed)return;design=value==="glass"?"glass":"natural";reflection.setEnabled(design==="glass");refresh()},
    setPhase(){},
    setMotion(value){reflection.setMotion(value)},
    refresh,
    destroy(){if(disposed)return;disposed=true;reflection.destroy();for(const [host,optic] of hosts){optic.remove();delete host.dataset.glassState}hosts.clear()}
  };
}
