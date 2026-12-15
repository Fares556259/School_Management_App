"use server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { getStudentAdminSchool } from "@/lib/studentProfile";
import { matchClassRoster } from "@/lib/classRoster";
import { revalidatePath } from "next/cache";
import { invalidateTenantTags } from "@/lib/cache";
export async function processClassRoster(classId:number,text:string,expectedCount:number|null,commit=false,previewStudentIds?:string[]){
 try{
  const schoolId=await getStudentAdminSchool();
  if(!Number.isInteger(classId)||typeof text!=="string"||text.length>100000)throw new Error("Liste invalide.");
  return await prisma.$transaction(async(tx:Prisma.TransactionClient)=>{
   if(commit)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('class-roster'), ${classId}::integer)`;
   const target=await tx.class.findFirst({where:{id:classId,schoolId},select:{id:true,levelId:true,level:{select:{level:true}},capacity:true}});
   if(!target)throw new Error("Classe introuvable.");
   const students=await tx.student.findMany({where:{schoolId},select:{id:true,name:true,surname:true,nationalId:true,classId:true,level:{select:{level:true}}}});
   const rows=matchClassRoster(text,students,classId,target.level.level);
   if(!commit)return {success:true as const,rows};
   if(expectedCount!==rows.length)throw new Error("Confirmez le nombre exact de lignes dans la liste source.");
   const matches=rows.flatMap(row=>row.student&&!row.error?[row.student]:[]);
   const selected=matches.map(student=>student.id);
   if(!selected.length)throw new Error("Aucun élève correspondant à affecter.");
   if(!Array.isArray(previewStudentIds)||previewStudentIds.length!==selected.length||
      selected.some((id,index)=>id!==previewStudentIds[index])){
    throw new Error("Les correspondances ont changé. Identifiez à nouveau les élèves avant de confirmer.");
   }
   const current=await tx.student.count({where:{schoolId,classId}});
   const adding=matches.filter(student=>student.classId!==classId).length;
   if(target.capacity>0&&current+adding>target.capacity)throw new Error("La capacité de cette classe serait dépassée.");
   const updated=await tx.student.updateMany({where:{id:{in:selected},schoolId,levelId:target.levelId,OR:[{classId:null},{classId}]},data:{classId}});
   if(updated.count!==selected.length)throw new Error("Une affectation a changé. Rechargez la liste avant de confirmer.");
   const saved=await tx.student.count({where:{id:{in:selected},schoolId,classId,levelId:target.levelId}});
   if(saved!==selected.length)throw new Error("Vérification échouée. Affectation annulée.");
   revalidatePath("/list/students");revalidatePath("/list/classes");revalidatePath(`/list/classes/${classId}`);
   invalidateTenantTags(schoolId,"students");invalidateTenantTags(schoolId,"classes");
   return {success:true as const,assigned:adding,alreadyAssigned:selected.length-adding};
  },{isolationLevel:"Serializable",timeout:20000});
 }catch(e){return {success:false as const,error:e instanceof Error?e.message:"Affectation échouée"};}
}
