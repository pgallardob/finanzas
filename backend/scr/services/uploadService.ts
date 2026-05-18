import { supabase } from "../config/supabase.js";

export const uploadFile = async (file: any, folder: string) => {
  const fileName = `${folder}/${Date.now()}_${file.originalname}`;
  
  const { error } = await supabase.storage
    .from("employee-documents")
    .upload(fileName, file.buffer, {
      contentType: file.mimetype
    });
    
  if (error) throw new Error(error.message);
  
  const { data } = supabase.storage
    .from("employee-documents")
    .getPublicUrl(fileName);
    
  return { fileUrl: data.publicUrl, fileName: file.originalname };
};
