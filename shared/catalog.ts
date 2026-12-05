import type { Seat } from '../server/types.ts';
import { COMPONENTS, IMPORTED_SYSTEMS } from './components.ts';
export const SYSTEMS=IMPORTED_SYSTEMS;
export const UNIT_TYPES:Record<string,{name:string;seat:Seat;theater:'space'|'ground';health:number;color:'red'|'black';red:number;black:number;green:number;capacity:number;carry:boolean;build:number;expansion?:boolean;max?:number;immobile?:boolean;icon?:string;buildIcon?:string}>={
 tie:{name:'СИД-истребитель',seat:'empire',theater:'space',health:1,color:'black',red:0,black:1,green:0,capacity:0,carry:true,build:1},
 striker:{name:'Ударный СИД',seat:'empire',theater:'ground',health:2,color:'red',red:0,black:1,green:1,capacity:0,carry:true,build:2,expansion:true},
 assault:{name:'Штурмовой транспорт',seat:'empire',theater:'space',health:2,color:'red',red:1,black:0,green:0,capacity:4,carry:false,build:2},
 destroyer:{name:'Звёздный разрушитель',seat:'empire',theater:'space',health:4,color:'red',red:2,black:1,green:0,capacity:6,carry:false,build:3},
 deathstar:{name:'Звезда Смерти',seat:'empire',theater:'space',health:99,color:'red',red:4,black:4,green:0,capacity:8,carry:false,build:3},
 unfinished:{name:'Недостроенная Звезда Смерти',seat:'empire',theater:'space',health:99,color:'red',red:0,black:0,green:0,capacity:0,carry:false,build:3,expansion:true},
 storm:{name:'Штурмовик',seat:'empire',theater:'ground',health:1,color:'black',red:0,black:1,green:0,capacity:0,carry:true,build:1},
 atst:{name:'AT-ST',seat:'empire',theater:'ground',health:2,color:'red',red:1,black:1,green:0,capacity:0,carry:true,build:2},
 tank:{name:'Штурмовой танк',seat:'empire',theater:'ground',health:2,color:'red',red:1,black:0,green:1,capacity:0,carry:true,build:2,expansion:true},
 atat:{name:'AT-AT',seat:'empire',theater:'ground',health:3,color:'red',red:2,black:1,green:0,capacity:0,carry:true,build:3},
 bunker:{name:'Командный бункер',seat:'empire',theater:'ground',health:3,color:'red',red:0,black:0,green:0,capacity:0,carry:false,build:3,expansion:true},
 superdestroyer:{name:'Суперразрушитель',seat:'empire',theater:'space',health:6,color:'red',red:3,black:2,green:0,capacity:6,carry:false,build:3,expansion:true},
 xwing:{name:'X-истребитель',seat:'rebels',theater:'space',health:1,color:'black',red:0,black:1,green:0,capacity:0,carry:true,build:1},
 ywing:{name:'Y-истребитель',seat:'rebels',theater:'space',health:1,color:'black',red:1,black:0,green:0,capacity:0,carry:true,build:1},
 uwing:{name:'U-истребитель',seat:'rebels',theater:'space',health:2,color:'red',red:0,black:1,green:1,capacity:2,carry:false,build:2,expansion:true},
 transport:{name:'Транспортник',seat:'rebels',theater:'space',health:2,color:'red',red:0,black:0,green:0,capacity:4,carry:false,build:1},
 corvette:{name:'Кореллианский корвет',seat:'rebels',theater:'space',health:2,color:'red',red:1,black:1,green:0,capacity:2,carry:false,build:2},
 cruiser:{name:'Мон-каламарский крейсер',seat:'rebels',theater:'space',health:4,color:'red',red:2,black:1,green:0,capacity:4,carry:false,build:3},
 trooper:{name:'Солдат повстанцев',seat:'rebels',theater:'ground',health:1,color:'black',red:0,black:1,green:0,capacity:0,carry:true,build:1},
 speeder:{name:'Аэроспидер',seat:'rebels',theater:'ground',health:2,color:'red',red:1,black:1,green:0,capacity:0,carry:true,build:2},
 vanguard:{name:'Авангард повстанцев',seat:'rebels',theater:'ground',health:2,color:'red',red:0,black:1,green:1,capacity:0,carry:true,build:2,expansion:true},
 shield:{name:'Генератор щита',seat:'rebels',theater:'ground',health:3,color:'red',red:0,black:0,green:0,capacity:0,carry:false,build:3},
 ion:{name:'Ионная пушка',seat:'rebels',theater:'ground',health:3,color:'red',red:0,black:0,green:0,capacity:0,carry:false,build:3}
};

// Static component declarations imported from the supplied module. Lua is never executed.
const unitIds:Record<string,string>={'Stormtrooper':'storm','Assault Tank':'tank','AT-ST':'atst','Shield Bunker':'bunker','AT-AT':'atat','TIE Fighter':'tie','TIE Striker':'striker','Assault Carrier':'assault','Star Destroyer':'destroyer','Super Star Destroyer':'superdestroyer','Interdictor':'interdictor','Death Star Under Construction':'unfinished','Death Star':'deathstar','Rebel Trooper':'trooper','Rebel Vanguard':'vanguard','Airspeeder':'speeder','Golan Arms Turret':'turret','Shield Generator':'shield','Ion Cannon':'ion','X-Wing':'xwing','Y-Wing':'ywing','U-Wing':'uwing','Rebel Transport':'transport','Corellian Corvette':'corvette','Nebulon-B Frigate':'frigate','Mon Cala Cruiser':'cruiser'};
const addedNames:Record<string,string>={interdictor:'Крейсер-заградитель',turret:'Турель «Голан армз»',frigate:'Фрегат «Небулон-Б»'};
const iconNames:Record<string,string>={'Mon Cala Cruiser':'Mon Calamari Cruiser'};
for(const unit of COMPONENTS.units){const id=unitIds[unit.name];if(!id)continue;const old=UNIT_TYPES[id];UNIT_TYPES[id]={...old,name:old?.name??addedNames[id]??unit.name,seat:unit.Faction==='Imperial'?'empire':'rebels',theater:unit.Theater==='Space'?'space':'ground',health:unit.Health,color:unit.HealthColor==='Black'?'black':'red',red:unit.RedDice,black:unit.BlackDice,green:unit.GreenDice,capacity:unit.Transport,carry:!!unit.NeedsTransport,build:old?.build??2,expansion:unit.Box==='RotE',max:unit.Max,immobile:unit.Immobile,buildIcon:unit.Build,icon:(COMPONENTS.unitIcons as Record<string,string>)[iconNames[unit.name]??unit.name]};}
